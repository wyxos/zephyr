import {mergeDeployOptions} from '../../config/preset-options.mjs'
import {selectDeploymentTarget} from '../configuration/select-deployment-target.mjs'
import {resolvePendingSnapshot} from './resolve-pending-snapshot.mjs'
import {runDeployment} from './run-deployment.mjs'
import {hasDeploymentTargetState, withDeploymentTargetState} from './deployment-target-state.mjs'

async function runRemoteTasks(config, options = {}) {
    return await runDeployment(config, {
        ...options,
        context: options.context
    })
}

function mergePresetExecutionMode(executionMode, presetState) {
    if (!presetState) {
        return executionMode
    }

    const effectiveDeployOptions = mergeDeployOptions(executionMode, presetState.options)

    return {
        ...executionMode,
        presetName: presetState.name,
        ...effectiveDeployOptions,
        skipChecks: executionMode.skipChecks === true ||
            (effectiveDeployOptions.skipTests === true && effectiveDeployOptions.skipLint === true)
    }
}

function validationPolicy(executionMode) {
    const skipLint = executionMode.skipLint === true

    return JSON.stringify([
        executionMode.skipTests === true,
        skipLint || executionMode.skipNpmLint === true,
        skipLint || executionMode.skipPint === true
    ])
}

function reusePreparedBranchExecutionMode(executionMode, deploymentConfig, previousPolicy, policy, logProcessing) {
    if (!previousPolicy) {
        return executionMode
    }

    if (previousPolicy !== policy) {
        return {...executionMode, skipVersioning: true}
    }

    logProcessing?.(
        `Reusing completed local preparation for branch ${deploymentConfig.branch}; skipping local checks and versioning for this target.`
    )

    return {
        ...executionMode,
        skipChecks: true,
        skipTests: true,
        skipLint: true,
        skipVersioning: true
    }
}

export async function resolvePresetDeployment({
    rootDir,
    configurationService,
    appContext,
    runPrompt,
    logProcessing,
    logSuccess,
    logWarning,
    emitEvent,
    baseExecutionMode,
    presetName,
    versionArg,
    persistOptions = true
} = {}) {
    let targetExecutionMode = {
        ...baseExecutionMode,
        presetName
    }
    appContext.executionMode = targetExecutionMode

    const {deploymentConfig, presetState} = await selectDeploymentTarget(rootDir, {
        configurationService,
        runPrompt,
        logProcessing,
        logSuccess,
        logWarning,
        emitEvent,
        executionMode: targetExecutionMode,
        promptPresetOptions: targetExecutionMode.setup !== true
    })

    targetExecutionMode = mergePresetExecutionMode(targetExecutionMode, presetState)
    appContext.executionMode = targetExecutionMode

    if (persistOptions && presetState) {
        await presetState.applyExecutionMode(targetExecutionMode)
    }

    return {deploymentConfig, presetState, targetExecutionMode, versionArg}
}

export async function runPresetDeployment(options = {}) {
    const {
        rootDir, appContext, runPrompt, logProcessing, logWarning, preparedBranches = null
    } = options
    const {deploymentConfig, presetState, versionArg, targetExecutionMode: resolvedMode} = await resolvePresetDeployment(options)
    let targetExecutionMode = resolvedMode

    const policy = validationPolicy(targetExecutionMode)
    const previousPolicy = preparedBranches?.get(deploymentConfig.branch)
    targetExecutionMode = reusePreparedBranchExecutionMode(
        targetExecutionMode,
        deploymentConfig,
        previousPolicy,
        policy,
        logProcessing
    )
    appContext.executionMode = targetExecutionMode

    async function deploy() {
        const snapshotToUse = targetExecutionMode.setup
            ? null
            : await resolvePendingSnapshot(rootDir, deploymentConfig, {
                runPrompt,
                logProcessing,
                logWarning,
                executionMode: targetExecutionMode
            })

        const deploymentOptions = {
            rootDir,
            snapshot: snapshotToUse,
            versionArg,
            context: appContext
        }

        if (presetState !== undefined) {
            deploymentOptions.presetState = presetState
        }

        await runRemoteTasks(deploymentConfig, deploymentOptions)
    }

    if (await hasDeploymentTargetState(rootDir, deploymentConfig)) {
        await withDeploymentTargetState(rootDir, deploymentConfig, deploy)
    } else {
        await deploy()
    }

    preparedBranches?.set(deploymentConfig.branch, policy)

    return targetExecutionMode
}
