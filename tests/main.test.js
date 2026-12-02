import {beforeEach, describe, expect, it, vi} from 'vitest'

const {
    appContext,
    configurationService,
    mockAccess,
    mockCreateConfigurationService,
    mockEnsureGitignoreEntry,
    mockEnsureProjectReleaseScript,
    mockNotifyWorkflowResult,
    mockReleaseNode,
    mockReleasePackageThenDeployConsumer,
    mockReleasePackagist,
    mockAssertLaravelSetupProject,
    mockResolveDeploymentGroup,
    mockResolvePendingSnapshot,
    mockRunDeployment,
    mockSelectDeploymentTarget,
    mockValidateLocalDependencies,
    mockWriteStderrLine
} = vi.hoisted(() => ({
    appContext: {
        logProcessing: vi.fn(),
        logSuccess: vi.fn(),
        logWarning: vi.fn(),
        logError: vi.fn(),
        runPrompt: vi.fn(),
        runCommand: vi.fn(),
        runCommandCapture: vi.fn(),
        createSshClient: vi.fn(),
        emitEvent: vi.fn(),
        hasInteractiveTerminal: true,
        executionMode: {
            interactive: true,
            json: false,
            workflow: 'deploy',
            presetName: null,
            maintenanceMode: null,
            skipChecks: false,
            skipGitHooks: false,
            resumePending: false,
            discardPending: false
        }
    },
    configurationService: {
        selectServer: vi.fn(),
        selectApp: vi.fn(),
        selectPreset: vi.fn(),
        ensureSshDetails: vi.fn()
    },
    mockAccess: vi.fn(),
    mockCreateConfigurationService: vi.fn(),
    mockEnsureGitignoreEntry: vi.fn(),
    mockEnsureProjectReleaseScript: vi.fn(),
    mockNotifyWorkflowResult: vi.fn(),
    mockReleaseNode: vi.fn(),
    mockReleasePackageThenDeployConsumer: vi.fn(),
    mockReleasePackagist: vi.fn(),
    mockAssertLaravelSetupProject: vi.fn(),
    mockResolveDeploymentGroup: vi.fn(),
    mockResolvePendingSnapshot: vi.fn(),
    mockRunDeployment: vi.fn(),
    mockSelectDeploymentTarget: vi.fn(),
    mockValidateLocalDependencies: vi.fn(),
    mockWriteStderrLine: vi.fn()
}))

vi.mock('node:fs/promises', () => ({
    default: {
        access: mockAccess,
        mkdir: vi.fn(),
        open: vi.fn(async () => ({writeFile: vi.fn(), close: vi.fn()})),
        unlink: vi.fn()
    },
    access: mockAccess
}))

vi.mock('#src/release-node.mjs', () => ({
    releaseNode: mockReleaseNode
}))

vi.mock('#src/release-packagist.mjs', () => ({
    releasePackagist: mockReleasePackagist
}))

vi.mock('#src/application/consumer/release-package-then-deploy-consumer.mjs', () => ({
    releasePackageThenDeployConsumer: mockReleasePackageThenDeployConsumer
}))

vi.mock('#src/dependency-scanner.mjs', () => ({
    validateLocalDependencies: mockValidateLocalDependencies
}))

vi.mock('#src/project/bootstrap.mjs', () => ({
    ensureGitignoreEntry: mockEnsureGitignoreEntry,
    ensureProjectReleaseScript: mockEnsureProjectReleaseScript
}))

vi.mock('#src/utils/notifications.mjs', () => ({
    notifyWorkflowResult: mockNotifyWorkflowResult
}))

vi.mock('#src/utils/output.mjs', () => ({
    writeStderrLine: mockWriteStderrLine
}))

vi.mock('#src/runtime/app-context.mjs', () => ({
    createAppContext: () => appContext
}))

vi.mock('#src/application/configuration/service.mjs', () => ({
    createConfigurationService: mockCreateConfigurationService
}))

vi.mock('#src/application/configuration/select-deployment-target.mjs', () => ({
    selectDeploymentTarget: mockSelectDeploymentTarget
}))

vi.mock('#src/application/configuration/deployment-groups.mjs', () => ({
    resolveDeploymentGroup: mockResolveDeploymentGroup
}))

vi.mock('#src/application/deploy/resolve-pending-snapshot.mjs', () => ({
    resolvePendingSnapshot: mockResolvePendingSnapshot
}))

vi.mock('#src/application/deploy/run-deployment.mjs', () => ({
    runDeployment: mockRunDeployment
}))

vi.mock('#src/application/deploy/verify-laravel-setup.mjs', () => ({
    assertLaravelSetupProject: mockAssertLaravelSetupProject
}))

describe('main entrypoint', () => {
    beforeEach(() => {
        vi.resetModules()

        mockAccess.mockReset()
        mockCreateConfigurationService.mockReset()
        mockEnsureGitignoreEntry.mockReset()
        mockEnsureProjectReleaseScript.mockReset()
        mockNotifyWorkflowResult.mockReset()
        mockReleaseNode.mockReset()
        mockReleasePackageThenDeployConsumer.mockReset()
        mockReleasePackagist.mockReset()
        mockAssertLaravelSetupProject.mockReset()
        mockResolveDeploymentGroup.mockReset()
        mockResolvePendingSnapshot.mockReset()
        mockRunDeployment.mockReset()
        mockSelectDeploymentTarget.mockReset()
        mockValidateLocalDependencies.mockReset()
        mockWriteStderrLine.mockReset()

        appContext.logProcessing.mockReset()
        appContext.logSuccess.mockReset()
        appContext.logWarning.mockReset()
        appContext.logError.mockReset()
        appContext.runPrompt.mockReset()
        appContext.runCommand.mockReset()
        appContext.runCommandCapture.mockReset()
        appContext.createSshClient.mockReset()
        appContext.emitEvent.mockReset()
        appContext.hasInteractiveTerminal = true
        appContext.executionMode = {
            interactive: true,
            json: false,
            workflow: 'deploy',
            presetName: null,
            maintenanceMode: null,
            skipChecks: false,
            skipGitHooks: false,
            resumePending: false,
            discardPending: false
        }

        mockCreateConfigurationService.mockReturnValue(configurationService)
        mockResolvePendingSnapshot.mockResolvedValue(null)
        mockRunDeployment.mockResolvedValue(undefined)
        mockEnsureGitignoreEntry.mockResolvedValue(undefined)
        mockEnsureProjectReleaseScript.mockResolvedValue(false)
        mockNotifyWorkflowResult.mockResolvedValue(true)
        mockAssertLaravelSetupProject.mockResolvedValue(undefined)
        mockValidateLocalDependencies.mockResolvedValue(undefined)
        mockReleaseNode.mockResolvedValue({name: '@wyxos/vibe', version: '3.1.23'})
        mockReleasePackagist.mockResolvedValue({name: 'wyxos/shift-php', version: '1.2.3'})
        mockReleasePackageThenDeployConsumer.mockResolvedValue(undefined)
        mockResolveDeploymentGroup.mockResolvedValue({
            name: 'Development v1-v4',
            presetNames: ['Development v1', 'Development v2']
        })
    })

    it('delegates node releases to the node release command', async () => {
        const {main} = await import('#src/main.mjs')

        await main('node')

        expect(appContext.logProcessing).toHaveBeenNthCalledWith(1, expect.stringMatching(/^Zephyr v\d+\.\d+\.\d+/))
        expect(mockReleaseNode).toHaveBeenCalledTimes(1)
        expect(mockReleasePackagist).not.toHaveBeenCalled()
        expect(mockNotifyWorkflowResult).toHaveBeenCalledWith(expect.objectContaining({
            status: 'success',
            workflow: 'deploy',
            rootDir: process.cwd()
        }))
    })

    it('treats skip-checks as shorthand for release lint and test skips', async () => {
        const {main} = await import('#src/main.mjs')

        await main({
            workflowType: 'node',
            skipChecks: true
        })

        expect(mockReleaseNode).toHaveBeenCalledWith(expect.objectContaining({
            skipLint: true,
            skipTests: true
        }))
    })

    it('updates and deploys a consumer app after a node package release', async () => {
        const {main} = await import('#src/main.mjs')

        await main({
            workflowType: 'node',
            versionArg: 'patch',
            thenDeploy: '../php/atlas',
            consumerPackage: '@wyxos/vibe',
            consumerPresetName: 'wyxos-release',
            consumerMaintenanceMode: false,
            consumerSkipChecks: true,
            consumerSkipVersioning: true,
            consumerSkipGitHooks: true,
            consumerAutoCommit: true
        })

        expect(mockReleaseNode).toHaveBeenCalledWith(expect.objectContaining({
            releaseType: 'patch'
        }))
        expect(mockReleasePackageThenDeployConsumer).toHaveBeenCalledWith(expect.objectContaining({
            producerRootDir: process.cwd(),
            consumerRootDir: '../php/atlas',
            releasedPackage: {name: '@wyxos/vibe', version: '3.1.23'},
            packageName: '@wyxos/vibe',
            presetName: 'wyxos-release',
            maintenanceMode: false,
            skipChecks: true,
            skipTests: true,
            skipLint: true,
            skipVersioning: true,
            skipGitHooks: true,
            autoCommit: true,
            explicitMaintenanceMode: true,
            explicitSkipChecks: true,
            explicitSkipTests: true,
            explicitSkipLint: true,
            explicitSkipVersioning: true,
            explicitSkipGitHooks: true,
            explicitAutoCommit: true
        }))
    })

    it('delegates Packagist releases to the Packagist release command', async () => {
        const {main} = await import('#src/main.mjs')

        await main('packagist')

        expect(appContext.logProcessing).toHaveBeenNthCalledWith(1, expect.stringMatching(/^Zephyr v\d+\.\d+\.\d+/))
        expect(mockReleasePackagist).toHaveBeenCalledTimes(1)
        expect(mockReleaseNode).not.toHaveBeenCalled()
        expect(mockNotifyWorkflowResult).toHaveBeenCalledWith(expect.objectContaining({
            status: 'success',
            workflow: 'deploy',
            rootDir: process.cwd()
        }))
    })

    it('bootstraps and runs the deployment workflow through the extracted actions', async () => {
        const deploymentConfig = {
            serverIp: '203.0.113.10',
            branch: 'main',
            projectPath: '~/webapps/demo'
        }
        const snapshot = {changedFiles: ['composer.json']}

        mockAccess.mockImplementation(async (filePath) => {
            if (/[\\/]package\.json$/.test(String(filePath))) {
                return undefined
            }

            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({deploymentConfig})
        mockResolvePendingSnapshot.mockResolvedValue(snapshot)

        const {main} = await import('#src/main.mjs')

        await main(null, 'minor')

        expect(appContext.logProcessing).toHaveBeenNthCalledWith(1, expect.stringMatching(/^Zephyr v\d+\.\d+\.\d+/))
        expect(mockCreateConfigurationService).toHaveBeenCalledWith(appContext)
        expect(mockEnsureGitignoreEntry).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({
            runCommand: appContext.runCommand,
            logSuccess: appContext.logSuccess,
            logWarning: appContext.logWarning
        }))
        expect(mockEnsureProjectReleaseScript).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({
            runPrompt: appContext.runPrompt,
            runCommand: appContext.runCommand
        }))
        expect(mockValidateLocalDependencies).toHaveBeenCalledWith(
            process.cwd(),
            appContext.runPrompt,
            appContext.logSuccess,
            {interactive: true, skipGitHooks: false}
        )
        expect(mockSelectDeploymentTarget).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({
            configurationService,
            runPrompt: appContext.runPrompt,
            logProcessing: appContext.logProcessing,
            logSuccess: appContext.logSuccess,
            logWarning: appContext.logWarning
        }))
        expect(mockResolvePendingSnapshot).toHaveBeenCalledWith(process.cwd(), deploymentConfig, expect.objectContaining({
            runPrompt: appContext.runPrompt,
            logProcessing: appContext.logProcessing,
            logWarning: appContext.logWarning
        }))
        expect(mockRunDeployment).toHaveBeenCalledWith(deploymentConfig, {
            rootDir: process.cwd(),
            snapshot,
            versionArg: 'minor',
            context: appContext
        })
        expect(mockNotifyWorkflowResult).toHaveBeenCalledWith(expect.objectContaining({
            status: 'success',
            workflow: 'deploy',
            rootDir: process.cwd()
        }))
    })

    it('runs setup mode without dependency validation or pending deployment snapshots', async () => {
        const deploymentConfig = {
            serverIp: '203.0.113.10',
            branch: 'main',
            projectPath: '~/webapps/demo'
        }

        mockAccess.mockImplementation(async (filePath) => {
            if (/[\\/]package\.json$/.test(String(filePath))) {
                return undefined
            }

            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({deploymentConfig})

        const {main} = await import('#src/main.mjs')

        await main({setup: true})

        expect(mockAssertLaravelSetupProject).toHaveBeenCalledWith(process.cwd())
        expect(mockValidateLocalDependencies).not.toHaveBeenCalled()
        expect(mockResolvePendingSnapshot).not.toHaveBeenCalled()
        expect(mockSelectDeploymentTarget).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({
            promptPresetOptions: false,
            executionMode: expect.objectContaining({
                setup: true
            })
        }))
        expect(mockRunDeployment).toHaveBeenCalledWith(deploymentConfig, expect.objectContaining({
            snapshot: null,
            context: expect.objectContaining({
                executionMode: expect.objectContaining({
                    setup: true
                })
            })
        }))
    })

    it('fails setup mode before local bootstrap when the project is not Laravel', async () => {
        mockAssertLaravelSetupProject.mockRejectedValue(Object.assign(
            new Error('Zephyr setup is only supported for Laravel app projects.'),
            {code: 'ZEPHYR_SETUP_REQUIRES_LARAVEL'}
        ))

        const {main} = await import('#src/main.mjs')

        await expect(main({setup: true})).rejects.toMatchObject({
            code: 'ZEPHYR_SETUP_REQUIRES_LARAVEL'
        })

        expect(mockEnsureGitignoreEntry).not.toHaveBeenCalled()
        expect(mockEnsureProjectReleaseScript).not.toHaveBeenCalled()
        expect(mockSelectDeploymentTarget).not.toHaveBeenCalled()
        expect(mockRunDeployment).not.toHaveBeenCalled()
    })

    it('merges preset-backed deploy options into the execution mode before running deployment', async () => {
        const deploymentConfig = {
            serverIp: '203.0.113.10',
            branch: 'main',
            projectPath: '~/webapps/demo'
        }
        const applyExecutionMode = vi.fn().mockResolvedValue(false)

        mockAccess.mockImplementation(async () => {
            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({
            deploymentConfig,
            presetState: {
                name: 'Production',
                options: {
                    maintenanceMode: true,
                    skipGitHooks: false,
                    skipTests: true,
                    skipLint: true,
                    skipVersioning: true,
                    autoCommit: true
                },
                applyExecutionMode
            }
        })

        const {main} = await import('#src/main.mjs')

        await main({
            nonInteractive: true,
            presetName: 'Production'
        })

        expect(applyExecutionMode).toHaveBeenCalledWith(expect.objectContaining({
            presetName: 'Production',
            maintenanceMode: true,
            skipTests: true,
            skipLint: true,
            skipVersioning: true,
            autoCommit: true
        }))
        expect(mockRunDeployment).toHaveBeenCalledWith(deploymentConfig, expect.objectContaining({
            presetState: expect.objectContaining({
                name: 'Production'
            }),
            context: expect.objectContaining({
                executionMode: expect.objectContaining({
                    presetName: 'Production',
                    maintenanceMode: true,
                    skipTests: true,
                    skipLint: true,
                    skipVersioning: true,
                    autoCommit: true
                })
            })
        }))
    })

    it('does not treat parse-shaped default deploy options as explicit preset overrides', async () => {
        const deploymentConfig = {
            serverIp: '203.0.113.10',
            branch: 'development',
            projectPath: '~/webapps/demo'
        }
        const applyExecutionMode = vi.fn().mockResolvedValue(false)

        mockAccess.mockImplementation(async () => {
            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({
            deploymentConfig,
            presetState: {
                name: 'Development',
                options: {
                    maintenanceMode: false,
                    skipGitHooks: true,
                    skipTests: true,
                    skipLint: true,
                    skipVersioning: true,
                    autoCommit: true
                },
                applyExecutionMode
            }
        })

        const {parseCliOptions} = await import('#src/cli/options.mjs')
        const {main} = await import('#src/main.mjs')

        await main(parseCliOptions(['--non-interactive', '--preset', 'Development']))

        expect(applyExecutionMode).toHaveBeenCalledWith(expect.objectContaining({
            presetName: 'Development',
            maintenanceMode: false,
            skipGitHooks: true,
            skipTests: true,
            skipLint: true,
            skipVersioning: true,
            autoCommit: true,
            explicitMaintenanceMode: false,
            explicitSkipGitHooks: false,
            explicitSkipTests: false,
            explicitSkipLint: false,
            explicitSkipVersioning: false,
            explicitAutoCommit: false
        }))
        expect(mockRunDeployment).toHaveBeenCalledWith(deploymentConfig, expect.objectContaining({
            context: expect.objectContaining({
                executionMode: expect.objectContaining({
                    presetName: 'Development',
                    maintenanceMode: false,
                    skipGitHooks: true,
                    skipTests: true,
                    skipLint: true,
                    skipVersioning: true,
                    autoCommit: true
                })
            })
        }))
    })

    it.each([
        ['reuses matching checks', {}, true],
        ['runs different checks', {skipPint: true}, false]
    ])('%s for presets deploying the same branch', async (_, firstLintPolicy, reuse) => {
        const firstPresetState = {
            name: 'Development v1',
            options: {
                maintenanceMode: false,
                skipGitHooks: false,
                skipTests: false,
                skipLint: false,
                ...firstLintPolicy,
                skipVersioning: true,
                autoCommit: false
            },
            applyExecutionMode: vi.fn().mockResolvedValue(false)
        }
        const secondPresetState = {
            name: 'Development v2',
            options: {
                maintenanceMode: false,
                skipGitHooks: false,
                skipTests: false,
                skipLint: false,
                skipVersioning: true,
                autoCommit: false
            },
            applyExecutionMode: vi.fn().mockResolvedValue(false)
        }

        mockAccess.mockImplementation(async () => {
            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget
            .mockResolvedValueOnce({
                deploymentConfig: {
                    serverIp: '203.0.113.10',
                    branch: 'development',
                    projectPath: '~/webapps/demo'
                },
                presetState: firstPresetState
            })
            .mockResolvedValueOnce({
                deploymentConfig: {
                    serverIp: '203.0.113.10',
                    branch: 'development',
                    projectPath: '~/webapps/demo-v2'
                },
                presetState: secondPresetState
            })
        appContext.executionMode = {
            ...appContext.executionMode,
            interactive: false,
            groupName: 'Development v1-v4'
        }

        const {main} = await import('#src/main.mjs')

        await main({
            nonInteractive: true,
            groupName: 'Development v1-v4'
        })

        expect(mockResolveDeploymentGroup).toHaveBeenCalledWith(process.cwd(), expect.objectContaining({
            groupName: 'Development v1-v4',
            strict: true,
            allowMigration: false
        }))
        expect(mockSelectDeploymentTarget).toHaveBeenNthCalledWith(1, process.cwd(), expect.objectContaining({
            executionMode: expect.objectContaining({
                presetName: 'Development v1',
                groupName: 'Development v1-v4'
            })
        }))
        expect(mockSelectDeploymentTarget).toHaveBeenNthCalledWith(2, process.cwd(), expect.objectContaining({
            executionMode: expect.objectContaining({
                presetName: 'Development v2',
                groupName: 'Development v1-v4'
            })
        }))
        expect(mockResolvePendingSnapshot).toHaveBeenNthCalledWith(1, process.cwd(), expect.any(Object), expect.objectContaining({
            executionMode: expect.objectContaining({
                skipTests: false,
                skipLint: false,
                ...firstLintPolicy,
                skipVersioning: true
            })
        }))
        expect(mockResolvePendingSnapshot).toHaveBeenNthCalledWith(2, process.cwd(), expect.any(Object), expect.objectContaining({
            executionMode: expect.objectContaining({
                skipChecks: reuse,
                skipTests: reuse,
                skipLint: reuse,
                skipVersioning: true
            })
        }))
        expect(mockRunDeployment).toHaveBeenCalledTimes(2)
        expect(firstPresetState.applyExecutionMode).toHaveBeenCalledWith(expect.objectContaining({
            skipTests: false,
            skipLint: false
        }))
        expect(secondPresetState.applyExecutionMode).toHaveBeenCalledWith(expect.objectContaining({
            skipTests: false,
            skipLint: false
        }))
    })

    it('emits JSON lifecycle events for a successful non-interactive deployment', async () => {
        const deploymentConfig = {
            serverName: 'production',
            serverIp: '203.0.113.10',
            projectPath: '~/webapps/demo',
            branch: 'main',
            sshUser: 'forge',
            sshKey: '~/.ssh/id_rsa'
        }

        mockAccess.mockImplementation(async () => {
            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({deploymentConfig})
        appContext.executionMode = {
            interactive: false,
            json: true,
            workflow: 'deploy',
            presetName: 'production',
            maintenanceMode: false,
            skipChecks: false,
            skipGitHooks: false,
            resumePending: false,
            discardPending: false
        }

        const {main} = await import('#src/main.mjs')

        await main({
            nonInteractive: true,
            json: true,
            presetName: 'production',
            maintenanceMode: false,
            context: appContext
        })

        expect(appContext.runPrompt).not.toHaveBeenCalled()
        expect(appContext.emitEvent).toHaveBeenNthCalledWith(1, 'run_started', expect.objectContaining({
            message: expect.stringMatching(/^Zephyr v\d+\.\d+\.\d+ starting$/)
        }))
        expect(appContext.emitEvent).toHaveBeenLastCalledWith('run_completed', expect.objectContaining({
            message: 'Zephyr workflow completed successfully.'
        }))
        expect(appContext.emitEvent.mock.calls.filter(([event]) => event === 'run_completed')).toHaveLength(1)
        expect(appContext.emitEvent.mock.calls.filter(([event]) => event === 'run_failed')).toHaveLength(0)
        expect(mockNotifyWorkflowResult).not.toHaveBeenCalled()
    })

    it('emits a JSON failure event for invalid options before running a workflow', async () => {
        appContext.executionMode = {
            interactive: false,
            json: true,
            workflow: 'release-packagist',
            presetName: null,
            maintenanceMode: null,
            skipChecks: false,
            skipGitHooks: false,
            resumePending: false,
            discardPending: false
        }

        const {main} = await import('#src/main.mjs')
        const result = main({
            workflowType: 'packagist',
            nonInteractive: true,
            json: true,
            presetName: 'production',
            context: appContext
        })
        let failure = null

        try {
            await result
        } catch (error) {
            failure = error
        }

        expect(failure).toMatchObject({
            code: 'ZEPHYR_INVALID_OPTIONS'
        })

        expect(appContext.emitEvent).toHaveBeenCalledTimes(1)
        expect(appContext.emitEvent).toHaveBeenCalledWith('run_failed', expect.objectContaining({
            code: 'ZEPHYR_INVALID_OPTIONS',
            message: '--preset is only valid for app deployments.'
        }))
        expect(mockNotifyWorkflowResult).not.toHaveBeenCalled()
    })

    it('refuses interactive app deployments without a real interactive terminal', async () => {
        appContext.hasInteractiveTerminal = false

        const {main} = await import('#src/main.mjs')
        let failure = null

        try {
            await main({context: appContext})
        } catch (error) {
            failure = error
        }

        expect(failure).toMatchObject({
            code: 'ZEPHYR_INTERACTIVE_SESSION_REQUIRED'
        })
        expect(mockEnsureGitignoreEntry).not.toHaveBeenCalled()
        expect(mockRunDeployment).not.toHaveBeenCalled()
        expect(mockNotifyWorkflowResult).toHaveBeenCalledWith(expect.objectContaining({
            status: 'failure',
            workflow: 'deploy',
            rootDir: process.cwd(),
            message: expect.stringContaining('interactive terminal')
        }))
    })

    it('sends a failure notification for non-JSON workflow errors', async () => {
        const deploymentConfig = {
            serverIp: '203.0.113.10',
            branch: 'main',
            projectPath: '~/webapps/demo'
        }

        mockAccess.mockImplementation(async (filePath) => {
            if (/[\\/]package\.json$/.test(String(filePath))) {
                return undefined
            }

            throw Object.assign(new Error('ENOENT'), {code: 'ENOENT'})
        })
        mockSelectDeploymentTarget.mockResolvedValue({deploymentConfig})
        mockResolvePendingSnapshot.mockResolvedValue(null)
        mockRunDeployment.mockRejectedValue(new Error('deploy blew up'))

        const {main} = await import('#src/main.mjs')

        await expect(main()).rejects.toThrow('deploy blew up')

        expect(mockNotifyWorkflowResult).toHaveBeenCalledWith(expect.objectContaining({
            status: 'failure',
            workflow: 'deploy',
            rootDir: process.cwd(),
            message: 'deploy blew up'
        }))
    })
    it('retains safe structured failure details across the CLI event boundary', async () => {
        const failure=Object.assign(new Error('Build exited 42'),{code:'REMOTE_COMMAND_FAILED',data:{stepLabel:'Compile frontend assets',exitCode:42,reason:'fixture',secret:'must-not-be-emitted'}})
        mockReleaseNode.mockRejectedValue(failure)
        const {main}=await import('#src/main.mjs')
        await expect(main({workflowType:'node',json:true,nonInteractive:true})).rejects.toBe(failure)
        const event=appContext.emitEvent.mock.calls.find(([name])=>name==='run_failed')[1]
        expect(event).toMatchObject({code:'REMOTE_COMMAND_FAILED',data:{stepLabel:'Compile frontend assets',exitCode:42,reason:'fixture'}})
        expect(event.data).not.toHaveProperty('secret')
        expect(appContext.emitEvent.mock.calls.filter(([name])=>name==='run_completed')).toHaveLength(0)
    })

})
