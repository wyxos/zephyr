import process from 'node:process'

import {ensureCommittedChangesPushed, ensureLocalRepositoryState} from '../../deploy/local-repo.mjs'
import {bumpLocalPackageVersion} from './bump-local-package-version.mjs'
import {resolveLocalDeploymentContext} from './resolve-local-deployment-context.mjs'
import {resolveLocalDeploymentCheckSupport, runLocalDeploymentChecks} from './run-local-deployment-checks.mjs'

export async function prepareLocalDeployment(config, {
    snapshot = null,
    rootDir = process.cwd(),
    versionArg = null,
    skipGitHooks = false,
    skipTests = false,
    skipLint = false,
    skipNpmLint = false,
    skipPint = false,
    skipVersioning = false,
    autoCommit = false,
    interactive = true,
    runPrompt,
    runCommand,
    runCommandCapture,
    logProcessing,
    logSuccess,
    logWarning,
    onFrontendBuilt
} = {}) {
    await ensureLocalRepositoryState(config.branch, rootDir, {
        runPrompt,
        runCommand,
        runCommandCapture,
        logProcessing,
        logSuccess,
        logWarning,
        skipGitHooks,
        autoCommit
    })

    const context = await resolveLocalDeploymentContext(rootDir)
    const checkSupport = await resolveLocalDeploymentCheckSupport({
        rootDir,
        isLaravel: context.isLaravel,
        skipTests,
        skipLint,
        skipNpmLint,
        skipPint,
        runCommandCapture
    })

    if (!snapshot && context.isLaravel) {
        await runLocalDeploymentChecks({
            rootDir,
            isLaravel: context.isLaravel,
            hasHook: context.hasHook,
            skipGitHooks,
            skipTests,
            skipLint,
            skipNpmLint,
            skipPint,
            forceRunWhenHookPresent: true,
            runCommand,
            runCommandCapture,
            logProcessing,
            logSuccess,
            logWarning,
            lintCommands: checkSupport.lintCommands,
            buildCommand: checkSupport.buildCommand,
            testCommand: checkSupport.testCommand,
            onFrontendBuilt
        })

        if (skipVersioning) {
            logWarning?.('Skipping deployment version update because --skip-versioning flag was provided.')
        } else {
            await bumpLocalPackageVersion(rootDir, {
                versionArg,
                skipGitHooks,
                interactive,
                runPrompt,
                runCommand,
                runCommandCapture,
                logProcessing,
                logSuccess,
                logWarning
            })
        }

        await ensureCommittedChangesPushed(config.branch, rootDir, {
            runCommand,
            runCommandCapture,
            logProcessing,
            logSuccess,
            logWarning,
            skipGitHooks
        })

        return context
    }

    await runLocalDeploymentChecks({
        rootDir,
        isLaravel: context.isLaravel,
        hasHook: context.hasHook,
        skipGitHooks,
        skipTests,
        skipLint,
        skipNpmLint,
        skipPint,
        runCommand,
        runCommandCapture,
        logProcessing,
        logSuccess,
        logWarning,
        lintCommands: checkSupport.lintCommands,
        buildCommand: checkSupport.buildCommand,
        testCommand: checkSupport.testCommand,
        onFrontendBuilt
    })

    return context
}
