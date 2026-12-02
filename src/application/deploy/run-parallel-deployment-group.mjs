import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import {readLocalLock} from '../../deploy/locks.mjs'
import {loadPendingTasksSnapshot} from '../../deploy/snapshots.mjs'
import {getErrorCode, ZephyrError} from '../../runtime/errors.mjs'
import {ensureDirectory, getProjectConfigDir} from '../../utils/paths.mjs'
import {withDeploymentGroupRecovery} from './deployment-recovery.mjs'
import {getDeploymentTargetStateDir, hasDeploymentTargetState, withDeploymentTargetState} from './deployment-target-state.mjs'
import {normalizeDeploymentCiPolicy} from './github-ci-gate.mjs'
import {prepareDeploymentArtifacts} from './prepare-deployment-artifacts.mjs'
import {runDeployment} from './run-deployment.mjs'
import {resolvePresetDeployment} from './run-preset-deployment.mjs'

export async function withProjectDeploymentLease(rootDir, callback, {logWarning} = {}) {
    const directory = getProjectConfigDir(rootDir)
    const leasePath = path.join(directory, 'deployment-dispatch.lock')
    await ensureDirectory(directory)
    let handle

    try {
        handle = await fs.open(leasePath, 'wx')
    } catch (error) {
        if (error.code !== 'EEXIST') throw error
        throw new ZephyrError(
            'An app release already owns this checkout. If it was interrupted, inspect .zephyr/deployment-dispatch.lock before clearing it.',
            {code: 'ZEPHYR_PROJECT_DEPLOYMENT_BUSY'}
        )
    }

    let released = false
    async function release() {
        if (released) return
        released = true
        await handle.close()
        await fs.unlink(leasePath)
    }

    try {
        await handle.writeFile(JSON.stringify({pid: process.pid, host: os.hostname()}))
        return await withDeploymentGroupRecovery(callback, {logWarning, terminate: async signal => {
            try {
                await release()
            } finally {
                process.kill(process.pid, signal)
            }
        }})
    } finally {
        await release()
    }
}

function localPolicy(mode) {
    const {skipLint, skipNpmLint, skipPint, skipTests, skipGitHooks, autoCommit} = mode
    return JSON.stringify([
        Boolean(skipLint || skipNpmLint), Boolean(skipLint || skipPint),
        Boolean(skipTests), Boolean(skipGitHooks), Boolean(autoCommit),
        mode.frontendBuildStrategy ?? 'remote', normalizeDeploymentCiPolicy(mode.ci)
    ])
}

function hostedStepLimit(limit) {
    let active = 0
    const waiting = []
    return async callback => {
        if (active >= limit) await new Promise(resolve => waiting.push(resolve))
        else active += 1

        try {
            return await callback()
        } finally {
            const next = waiting.shift()
            if (next) next()
            else active -= 1
        }
    }
}

export function createHostStepScheduler() {
    const hosts = new Map()
    return (server, label, callback) => {
        if (!hosts.has(server)) {
            hosts.set(server, {heavy: hostedStepLimit(2), sharedServices: hostedStepLimit(1)})
        }
        const {heavy, sharedServices} = hosts.get(server)
        if (/^(Install (Composer|Node) dependencies|Compile frontend assets)$/.test(label)) return heavy(callback)
        if (/^(Run database migrations|Clear Laravel caches|Restart (queue|Horizon) workers)$/.test(label)) return sharedServices(callback)
        return callback()
    }
}

function targetContext(context, presetName) {
    const scoped = {...context}
    for (const key of ['logProcessing', 'logSuccess', 'logWarning', 'logError']) {
        if (context[key]) scoped[key] = message => context[key](`[${presetName}] ${message}`)
    }
    if (context.emitEvent) {
        scoped.emitEvent = (event, payload = {}) => context.emitEvent(event, {
            ...payload,
            data: {...payload.data, presetName}
        })
    }
    return scoped
}

async function validateTargets(rootDir, targets) {
    if (await readLocalLock(rootDir) || await loadPendingTasksSnapshot(rootDir)) {
        throw new ZephyrError('Resolve the existing deployment lock or pending release with its preset before deploying in parallel.', {code: 'ZEPHYR_GROUP_PENDING'})
    }

    const first = targets[0]
    const seen = new Set()
    for (const {deploymentConfig, targetExecutionMode, presetName} of targets) {
        if (deploymentConfig.branch !== first.deploymentConfig.branch
            || localPolicy(targetExecutionMode) !== localPolicy(first.targetExecutionMode)
            || !targetExecutionMode.skipVersioning) {
            throw new ZephyrError('Parallel targets must share a branch and local preparation settings, with versioning disabled.', {code: 'ZEPHYR_GROUP_INCOMPATIBLE'})
        }
        const stateDir = getDeploymentTargetStateDir(rootDir, deploymentConfig)
        if (seen.has(stateDir)) {
            throw new ZephyrError(`The group selects the same application more than once (${presetName}).`, {code: 'ZEPHYR_GROUP_DUPLICATE_TARGET'})
        }
        seen.add(stateDir)
        if (await hasDeploymentTargetState(rootDir, deploymentConfig)) {
            throw new ZephyrError(`Preset "${presetName}" has a lock or pending release. Inspect it and recover with --preset first.`, {code: 'ZEPHYR_GROUP_PENDING'})
        }
    }
}

export async function runParallelDeploymentGroup({
    rootDir, configurationService, appContext, presetNames, baseExecutionMode, jobs,
    signal = new AbortController().signal,
    resolvePreset = resolvePresetDeployment,
    prepare = prepareDeploymentArtifacts,
    deploy = runDeployment
}) {
    const targets = []
    for (const presetName of presetNames) {
        const context = targetContext(appContext, presetName)
        const target = await resolvePreset({
            rootDir, configurationService, appContext: context, runPrompt: context.runPrompt,
            logProcessing: context.logProcessing, logSuccess: context.logSuccess,
            logWarning: context.logWarning, emitEvent: context.emitEvent,
            baseExecutionMode, presetName, persistOptions: false
        })
        targets.push({...target, presetName, context})
    }
    await validateTargets(rootDir, targets)
    const first = targets[0]
    const prepared = await prepare(first.deploymentConfig, {
        rootDir,
        context: {...appContext, executionMode: first.targetExecutionMode},
        frontendBuildStrategy: first.targetExecutionMode.frontendBuildStrategy ?? 'remote',
        signal
    })

    const runHostedStep = createHostStepScheduler()
    const results = Array(targets.length)
    let index = 0

    async function runNext() {
        while (index < targets.length && !signal.aborted) {
            const position = index++
            const {deploymentConfig, context, presetName} = targets[position]
            try {
                context.emitEvent?.('group_target_started', {message: `Deploying ${presetName}`})
                await withDeploymentTargetState(rootDir, deploymentConfig, () => deploy(deploymentConfig, {
                    rootDir, context, prepared,
                    scheduleRemoteStep: (label, callback) => runHostedStep(
                        deploymentConfig.serverIp ?? deploymentConfig.serverName, label, callback
                    )
                }))
                results[position] = {presetName, status: 'succeeded'}
            } catch (error) {
                results[position] = {presetName, status: 'failed', code: getErrorCode(error)}
                context.logError?.(error.message)
            }
            context.emitEvent?.('group_target_finished', {message: `${presetName}: ${results[position].status}`, data: results[position]})
        }
    }

    try {
        await Promise.all(Array.from({length: Math.min(jobs, targets.length)}, runNext))
    } finally {
        try {
            await prepared.frontendArtifact?.cleanupLocal()
        } catch (error) {
            appContext.logWarning?.(`Shared frontend artifact cleanup failed: ${error.message}`)
        }
    }

    const summary = targets.map(({presetName}, position) => results[position] ?? {presetName, status: 'cancelled'})
    appContext.emitEvent?.('group_completed', {
        message: 'Parallel deployment results',
        data: {expectedCommit: prepared.expectedCommit, targets: summary}
    })
    appContext.logProcessing?.(summary.map(({presetName, status}) => `${presetName}: ${status}`).join('\n'))
    if (summary.some(({status}) => status !== 'succeeded')) {
        throw new ZephyrError('One or more group deployments did not complete. Inspect the affected presets before retrying.', {code: 'ZEPHYR_GROUP_FAILED'})
    }

    return summary
}
