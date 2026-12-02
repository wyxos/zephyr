import fs from 'node:fs/promises'
import {createRequire} from 'node:module'
import path from 'node:path'
import process from 'node:process'

import {validateCliOptions} from './cli/options.mjs'
import {releaseNode} from './release-node.mjs'
import {releasePackagist} from './release-packagist.mjs'
import {validateLocalDependencies} from './dependency-scanner.mjs'
import * as bootstrap from './project/bootstrap.mjs'
import {getErrorCode, getSafeErrorData, ZephyrError} from './runtime/errors.mjs'
import {PROJECT_CONFIG_DIR} from './utils/paths.mjs'
import {writeStderrLine} from './utils/output.mjs'
import {createAppContext} from './runtime/app-context.mjs'
import {createConfigurationService} from './application/configuration/service.mjs'
import {resolveDeploymentGroup} from './application/configuration/deployment-groups.mjs'
import {runPresetDeployment} from './application/deploy/run-preset-deployment.mjs'
import {runParallelDeploymentGroup, withProjectDeploymentLease} from './application/deploy/run-parallel-deployment-group.mjs'
import {assertLaravelSetupProject} from './application/deploy/verify-laravel-setup.mjs'
import {releasePackageThenDeployConsumer} from './application/consumer/release-package-then-deploy-consumer.mjs'
import {SKIP_GIT_HOOKS_WARNING} from './utils/git-hooks.mjs'
import {notifyWorkflowResult} from './utils/notifications.mjs'

const RELEASE_SCRIPT_NAME = 'release'
const RELEASE_SCRIPT_COMMAND = 'npx @wyxos/zephyr@latest'
const require = createRequire(import.meta.url)
const {version: ZEPHYR_VERSION} = require('../package.json')

function hasOwnOption(options, key) {
    return Object.prototype.hasOwnProperty.call(options, key)
}

function resolveExplicitOption(options, explicitKey, ...valueKeys) {
    if (hasOwnOption(options, explicitKey)) {
        return options[explicitKey] === true
    }

    return valueKeys.some((key) => hasOwnOption(options, key))
}

function normalizeMainOptions(firstArg = null, secondArg = null) {
    if (firstArg && typeof firstArg === 'object' && !Array.isArray(firstArg)) {
        return {
            workflowType: firstArg.workflowType ?? firstArg.type ?? null,
            versionArg: firstArg.versionArg ?? null,
            nonInteractive: firstArg.nonInteractive === true,
            thenDeploy: firstArg.thenDeploy ?? null,
            json: firstArg.json === true,
            setup: firstArg.setup === true,
            presetName: firstArg.presetName ?? null,
            groupName: firstArg.groupName ?? null,
            jobs: firstArg.jobs ?? 1,
            resumePending: firstArg.resumePending === true,
            discardPending: firstArg.discardPending === true,
            maintenanceMode: firstArg.maintenanceMode ?? null,
            frontendBuildStrategy: firstArg.frontendBuildStrategy ?? null,
            autoCommit: firstArg.autoCommit === true,
            skipVersioning: firstArg.skipVersioning === true,
            skipGitHooks: firstArg.skipGitHooks === true,
            skipChecks: firstArg.skipChecks === true,
            skipTests: firstArg.skipTests === true || firstArg.skipChecks === true,
            skipLint: firstArg.skipLint === true || firstArg.skipChecks === true,
            skipBuild: firstArg.skipBuild === true,
            skipDeploy: firstArg.skipDeploy === true,
            consumerPackage: firstArg.consumerPackage ?? null,
            consumerPresetName: firstArg.consumerPresetName ?? null,
            consumerMaintenanceMode: firstArg.consumerMaintenanceMode ?? null,
            consumerSkipChecks: firstArg.consumerSkipChecks === true,
            consumerSkipTests: firstArg.consumerSkipTests === true || firstArg.consumerSkipChecks === true,
            consumerSkipLint: firstArg.consumerSkipLint === true || firstArg.consumerSkipChecks === true,
            consumerSkipVersioning: firstArg.consumerSkipVersioning === true,
            consumerSkipGitHooks: firstArg.consumerSkipGitHooks === true,
            consumerAutoCommit: firstArg.consumerAutoCommit === true,
            explicitConsumerMaintenanceMode: resolveExplicitOption(firstArg, 'explicitConsumerMaintenanceMode', 'consumerMaintenanceMode'),
            explicitConsumerSkipChecks: resolveExplicitOption(firstArg, 'explicitConsumerSkipChecks', 'consumerSkipChecks'),
            explicitConsumerSkipTests: resolveExplicitOption(firstArg, 'explicitConsumerSkipTests', 'consumerSkipTests', 'consumerSkipChecks'),
            explicitConsumerSkipLint: resolveExplicitOption(firstArg, 'explicitConsumerSkipLint', 'consumerSkipLint', 'consumerSkipChecks'),
            explicitConsumerSkipVersioning: resolveExplicitOption(firstArg, 'explicitConsumerSkipVersioning', 'consumerSkipVersioning'),
            explicitConsumerSkipGitHooks: resolveExplicitOption(firstArg, 'explicitConsumerSkipGitHooks', 'consumerSkipGitHooks'),
            explicitConsumerAutoCommit: resolveExplicitOption(firstArg, 'explicitConsumerAutoCommit', 'consumerAutoCommit'),
            explicitMaintenanceMode: resolveExplicitOption(firstArg, 'explicitMaintenanceMode', 'maintenanceMode'),
            explicitFrontendBuildStrategy: resolveExplicitOption(
                firstArg,
                'explicitFrontendBuildStrategy',
                'frontendBuildStrategy'
            ),
            explicitAutoCommit: resolveExplicitOption(firstArg, 'explicitAutoCommit', 'autoCommit'),
            explicitSkipVersioning: resolveExplicitOption(firstArg, 'explicitSkipVersioning', 'skipVersioning'),
            explicitSkipGitHooks: resolveExplicitOption(firstArg, 'explicitSkipGitHooks', 'skipGitHooks'),
            explicitSkipChecks: resolveExplicitOption(firstArg, 'explicitSkipChecks', 'skipChecks'),
            explicitSkipTests: resolveExplicitOption(firstArg, 'explicitSkipTests', 'skipTests', 'skipChecks'),
            explicitSkipLint: resolveExplicitOption(firstArg, 'explicitSkipLint', 'skipLint', 'skipChecks'),
            context: firstArg.context ?? null
        }
    }

    return {
        workflowType: firstArg ?? null,
        versionArg: secondArg ?? null,
        nonInteractive: false,
        thenDeploy: null,
        json: false,
        setup: false,
        presetName: null,
        groupName: null,
        jobs: 1,
        resumePending: false,
        discardPending: false,
        maintenanceMode: null,
        frontendBuildStrategy: null,
        autoCommit: false,
        skipVersioning: false,
        skipGitHooks: false,
        skipChecks: false,
        skipTests: false,
        skipLint: false,
        skipBuild: false,
        skipDeploy: false,
        consumerPackage: null,
        consumerPresetName: null,
        consumerMaintenanceMode: null,
        consumerSkipChecks: false,
        consumerSkipTests: false,
        consumerSkipLint: false,
        consumerSkipVersioning: false,
        consumerSkipGitHooks: false,
        consumerAutoCommit: false,
        explicitConsumerMaintenanceMode: false,
        explicitConsumerSkipChecks: false,
        explicitConsumerSkipTests: false,
        explicitConsumerSkipLint: false,
        explicitConsumerSkipVersioning: false,
        explicitConsumerSkipGitHooks: false,
        explicitConsumerAutoCommit: false,
        explicitMaintenanceMode: false,
        explicitFrontendBuildStrategy: false,
        explicitAutoCommit: false,
        explicitSkipVersioning: false,
        explicitSkipGitHooks: false,
        explicitSkipChecks: false,
        explicitSkipTests: false,
        explicitSkipLint: false,
        context: null
    }
}

function resolveWorkflowName(workflowType = null) {
    if (workflowType === 'node' || workflowType === 'vue') {
        return `release-${workflowType}`
    }

    if (workflowType === 'packagist') {
        return 'release-packagist'
    }

    return 'deploy'
}

function assertInteractiveAppDeploySession({workflowType = null, executionMode = {}, appContext = {}} = {}) {
    const isAppDeploy = workflowType !== 'node' && workflowType !== 'vue' && workflowType !== 'packagist'

    if (!isAppDeploy || executionMode?.interactive === false) {
        return
    }

    if (appContext?.hasInteractiveTerminal !== false) {
        return
    }

    throw new ZephyrError(
        'Zephyr refuses interactive app deployments without a real interactive terminal. Rerun in a TTY, or use --non-interactive --preset <name> --maintenance on|off.',
        {code: 'ZEPHYR_INTERACTIVE_SESSION_REQUIRED'}
    )
}

async function main(optionsOrWorkflowType = null, versionArg = null) {
    const options = normalizeMainOptions(optionsOrWorkflowType, versionArg)
    const rootDir = process.cwd()

    const executionMode = {
        interactive: !options.nonInteractive,
        json: options.json === true && options.nonInteractive === true,
        workflow: resolveWorkflowName(options.workflowType),
        setup: options.setup === true,
        presetName: options.presetName,
        groupName: options.groupName,
        maintenanceMode: options.maintenanceMode,
        frontendBuildStrategy: options.frontendBuildStrategy,
        autoCommit: options.autoCommit === true,
        skipVersioning: options.skipVersioning === true,
        skipGitHooks: options.skipGitHooks === true,
        skipChecks: options.skipChecks === true,
        skipTests: options.skipTests === true,
        skipLint: options.skipLint === true,
        resumePending: options.resumePending,
        discardPending: options.discardPending,
        explicitMaintenanceMode: options.explicitMaintenanceMode === true,
        explicitFrontendBuildStrategy: options.explicitFrontendBuildStrategy === true,
        explicitAutoCommit: options.explicitAutoCommit === true,
        explicitSkipVersioning: options.explicitSkipVersioning === true,
        explicitSkipGitHooks: options.explicitSkipGitHooks === true,
        explicitSkipChecks: options.explicitSkipChecks === true,
        explicitSkipTests: options.explicitSkipTests === true,
        explicitSkipLint: options.explicitSkipLint === true
    }
    const appContext = options.context ?? createAppContext({executionMode})
    const {
        logProcessing,
        logSuccess,
        logWarning,
        logError,
        runPrompt,
        runCommand,
        emitEvent
    } = appContext
    let currentExecutionMode = {
        ...executionMode,
        ...(appContext.executionMode ?? {}),
        setup: executionMode.setup === true || appContext.executionMode?.setup === true
    }
    appContext.executionMode = currentExecutionMode
    const configurationService = createConfigurationService(appContext)

    try {
        validateCliOptions(options)

        if (currentExecutionMode.json) {
            emitEvent?.('run_started', {
                message: `Zephyr v${ZEPHYR_VERSION} starting`,
                data: {
                    version: ZEPHYR_VERSION,
                    workflow: currentExecutionMode.workflow,
                    setup: currentExecutionMode.setup === true,
                    nonInteractive: currentExecutionMode.interactive === false,
                    presetName: currentExecutionMode.presetName,
                    groupName: currentExecutionMode.groupName,
                    maintenanceMode: currentExecutionMode.maintenanceMode,
                    frontendBuildStrategy: currentExecutionMode.frontendBuildStrategy,
                    autoCommit: currentExecutionMode.autoCommit === true,
                    skipVersioning: currentExecutionMode.skipVersioning === true,
                    skipGitHooks: currentExecutionMode.skipGitHooks === true,
                    skipChecks: currentExecutionMode.skipChecks === true,
                    skipTests: currentExecutionMode.skipTests === true,
                    skipLint: currentExecutionMode.skipLint === true,
                    resumePending: currentExecutionMode.resumePending,
                    discardPending: currentExecutionMode.discardPending
                }
            })
        } else {
            logProcessing(`Zephyr v${ZEPHYR_VERSION}`)
        }

        if (currentExecutionMode.skipGitHooks) {
            logWarning(SKIP_GIT_HOOKS_WARNING)
        }

        assertInteractiveAppDeploySession({
            workflowType: options.workflowType,
            executionMode: currentExecutionMode,
            appContext
        })

        if (currentExecutionMode.setup) {
            await assertLaravelSetupProject(rootDir)
        }

        if (options.workflowType === 'node' || options.workflowType === 'vue') {
            const releasedPackage = await releaseNode({
                releaseType: options.versionArg,
                autoCommit: options.autoCommit,
                skipGitHooks: options.skipGitHooks,
                skipTests: options.skipTests,
                skipLint: options.skipLint,
                skipVersioning: options.skipVersioning,
                skipBuild: options.skipBuild,
                skipDeploy: options.skipDeploy,
                context: appContext
            })

            if (options.thenDeploy) {
                await releasePackageThenDeployConsumer({
                    producerRootDir: rootDir,
                    consumerRootDir: options.thenDeploy,
                    releasedPackage,
                    packageName: options.consumerPackage,
                    presetName: options.consumerPresetName,
                    maintenanceMode: options.consumerMaintenanceMode,
                    skipChecks: options.consumerSkipChecks,
                    skipTests: options.consumerSkipTests,
                    skipLint: options.consumerSkipLint,
                    skipVersioning: options.consumerSkipVersioning,
                    skipGitHooks: options.consumerSkipGitHooks,
                    autoCommit: options.consumerAutoCommit,
                    explicitMaintenanceMode: options.explicitConsumerMaintenanceMode,
                    explicitSkipChecks: options.explicitConsumerSkipChecks,
                    explicitSkipTests: options.explicitConsumerSkipTests,
                    explicitSkipLint: options.explicitConsumerSkipLint,
                    explicitSkipVersioning: options.explicitConsumerSkipVersioning,
                    explicitSkipGitHooks: options.explicitConsumerSkipGitHooks,
                    explicitAutoCommit: options.explicitConsumerAutoCommit,
                    json: currentExecutionMode.json
                })
            }

            emitEvent?.('run_completed', {
                message: 'Zephyr workflow completed successfully.',
                data: {
                    version: ZEPHYR_VERSION,
                    workflow: currentExecutionMode.workflow
                }
            })
            if (!currentExecutionMode.json) {
                await notifyWorkflowResult({
                    status: 'success',
                    workflow: currentExecutionMode.workflow,
                    presetName: currentExecutionMode.presetName,
                    rootDir
                })
            }
            return
        }

        if (options.workflowType === 'packagist') {
            await releasePackagist({
                releaseType: options.versionArg,
                autoCommit: options.autoCommit,
                skipGitHooks: options.skipGitHooks,
                skipTests: options.skipTests,
                skipLint: options.skipLint,
                skipVersioning: options.skipVersioning,
                context: appContext
            })

            emitEvent?.('run_completed', {
                message: 'Zephyr workflow completed successfully.',
                data: {
                    version: ZEPHYR_VERSION,
                    workflow: currentExecutionMode.workflow
                }
            })
            if (!currentExecutionMode.json) {
                await notifyWorkflowResult({
                    status: 'success',
                    workflow: currentExecutionMode.workflow,
                    presetName: currentExecutionMode.presetName,
                    rootDir
                })
            }
            return
        }

        const dispatchAppDeployment = async signal => {
            await bootstrap.ensureGitignoreEntry(rootDir, {
                projectConfigDir: PROJECT_CONFIG_DIR,
                runCommand,
                logSuccess,
                logWarning,
                skipGitHooks: currentExecutionMode.skipGitHooks
            })
            await bootstrap.ensureProjectReleaseScript(rootDir, {
                runPrompt,
                runCommand,
                logSuccess,
                logWarning,
                skipGitHooks: currentExecutionMode.skipGitHooks,
                interactive: currentExecutionMode.interactive,
                releaseScriptName: RELEASE_SCRIPT_NAME,
                releaseScriptCommand: RELEASE_SCRIPT_COMMAND
            })

            const packageJsonPath = path.join(rootDir, 'package.json')
            const composerJsonPath = path.join(rootDir, 'composer.json')
            const hasPackageJson = await fs.access(packageJsonPath).then(() => true).catch(() => false)
            const hasComposerJson = await fs.access(composerJsonPath).then(() => true).catch(() => false)

            if (!currentExecutionMode.setup && (hasPackageJson || hasComposerJson)) {
                logProcessing('Validating dependencies...')
                await validateLocalDependencies(rootDir, runPrompt, logSuccess, {
                    interactive: currentExecutionMode.interactive,
                    skipGitHooks: currentExecutionMode.skipGitHooks
                })
            }

            if (currentExecutionMode.groupName) {
                const deploymentGroup = await resolveDeploymentGroup(rootDir, {
                    groupName: currentExecutionMode.groupName,
                    logSuccess,
                    logWarning,
                    strict: currentExecutionMode.interactive === false,
                    allowMigration: currentExecutionMode.interactive !== false
                })
                const preparedBranches = new Map()
                const baseGroupExecutionMode = {...currentExecutionMode}

                logProcessing?.(`Running deployment group "${deploymentGroup.name}" with ${deploymentGroup.presetNames.length} presets.`)

                if (options.jobs > 1) {
                    await runParallelDeploymentGroup({
                        rootDir,
                        configurationService,
                        appContext,
                        baseExecutionMode: baseGroupExecutionMode,
                        presetNames: deploymentGroup.presetNames,
                        jobs: options.jobs,
                        signal
                    })
                    return
                }

                for (const [index, presetName] of deploymentGroup.presetNames.entries()) {
                    logProcessing?.(`\nDeploying group target ${index + 1}/${deploymentGroup.presetNames.length}: ${presetName}`)
                    currentExecutionMode = await runPresetDeployment({
                        rootDir,
                        configurationService,
                        appContext,
                        runPrompt,
                        logProcessing,
                        logSuccess,
                        logWarning,
                        emitEvent,
                        baseExecutionMode: baseGroupExecutionMode,
                        presetName,
                        versionArg: options.versionArg,
                        preparedBranches
                    })
                }
            } else {
                currentExecutionMode = await runPresetDeployment({
                    rootDir,
                    configurationService,
                    appContext,
                    runPrompt,
                    logProcessing,
                    logSuccess,
                    logWarning,
                    emitEvent,
                    baseExecutionMode: currentExecutionMode,
                    presetName: currentExecutionMode.presetName,
                    versionArg: options.versionArg
                })
            }
        }

        await withProjectDeploymentLease(rootDir, dispatchAppDeployment, {logWarning})

        emitEvent?.('run_completed', {
            message: 'Zephyr workflow completed successfully.',
            data: {
                version: ZEPHYR_VERSION,
                workflow: currentExecutionMode.workflow,
                groupName: currentExecutionMode.groupName
            }
        })
        if (!currentExecutionMode.json) {
            await notifyWorkflowResult({
                status: 'success',
                workflow: currentExecutionMode.workflow,
                presetName: currentExecutionMode.groupName ?? currentExecutionMode.presetName,
                rootDir
            })
        }
    } catch (error) {
        const errorCode = getErrorCode(error)
        emitEvent?.('run_failed', {
            message: error.message,
            code: errorCode,
            data: {
                ...getSafeErrorData(error),
                version: ZEPHYR_VERSION,
                workflow: currentExecutionMode.workflow
            }
        })

        if (!currentExecutionMode.json) {
            logError(error.message)
            if (errorCode === 'ZEPHYR_FAILURE' && error.stack) {
                writeStderrLine(error.stack)
            }
            await notifyWorkflowResult({
                status: 'failure',
                workflow: currentExecutionMode.workflow,
                presetName: currentExecutionMode.groupName ?? currentExecutionMode.presetName,
                rootDir,
                message: error.message
            })
        }

        throw error
    }
}

export {main}
