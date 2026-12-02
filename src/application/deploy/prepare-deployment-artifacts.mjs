import {ensureCommittedChangesPushed} from '../../deploy/local-repo.mjs'
import {ZephyrError} from '../../runtime/errors.mjs'
import {prepareLocalFrontendArtifact} from './frontend-artifact.mjs'
import {prepareLocalDeployment} from './prepare-local-deployment.mjs'
import {prepareDeploymentRelease} from './prepare-release.mjs'

export async function prepareDeploymentArtifacts(config, {
    rootDir,
    versionArg = null,
    context,
    signal,
    frontendBuildStrategy = context.executionMode?.frontendBuildStrategy ?? 'remote'
} = {}) {
    const {executionMode = {}, runCommand, runCommandCapture, runPrompt, logProcessing, logSuccess, logWarning} = context
    if (!executionMode.skipVersioning || versionArg) {
        throw new ZephyrError('Parallel deployments require --skip-versioning or presets that skip versioning.', {
            code: 'ZEPHYR_PARALLEL_VERSIONING_UNSUPPORTED'
        })
    }

    const assertActive = () => {
        if (signal?.aborted) throw new ZephyrError('Release cancelled during local preparation.', {code: 'ZEPHYR_RELEASE_CANCELLED'})
    }

    const localOptions = {runCommand, runCommandCapture, runPrompt, logProcessing, logSuccess, logWarning}
    let builtCommit = null
    const {requiredPhpVersion, isLaravel} = await prepareLocalDeployment(config, {
        ...localOptions,
        rootDir,
        skipGitHooks: executionMode.skipGitHooks === true,
        skipTests: executionMode.skipTests === true,
        skipLint: executionMode.skipLint === true,
        ...(executionMode.skipNpmLint === true ? {skipNpmLint: true} : {}),
        ...(executionMode.skipPint === true ? {skipPint: true} : {}),
        skipVersioning: true,
        autoCommit: executionMode.autoCommit === true,
        interactive: executionMode.interactive !== false,
        ...(frontendBuildStrategy === 'local-artifact' ? {
            onFrontendBuilt: async () => {
                const output = await runCommandCapture('git', ['rev-parse', 'HEAD'], {cwd: rootDir})
                builtCommit = String(output?.stdout ?? output).trim()
            }
        } : {})
    })

    assertActive()
    if (!isLaravel) {
        if (frontendBuildStrategy === 'local-artifact') {
            throw new ZephyrError('Local-artifact parallel deployments require a local Laravel project.', {
                code: 'ZEPHYR_PARALLEL_ARTIFACT_TARGET_INVALID'
            })
        }
        await ensureCommittedChangesPushed(config.branch, rootDir, {
            ...localOptions, skipGitHooks: executionMode.skipGitHooks === true
        })
    }

    const {expectedCommit} = await prepareDeploymentRelease({
        config, executionMode, rootDir, context, signal, requireExactCommit: true
    })
    assertActive()
    if (builtCommit && builtCommit !== expectedCommit) {
        throw new ZephyrError('Local HEAD changed after the shared frontend build.', {
            code: 'ZEPHYR_RELEASE_COMMIT_CHANGED'
        })
    }

    const frontendArtifact = frontendBuildStrategy === 'local-artifact'
        ? await prepareLocalFrontendArtifact({
            rootDir, runCommand, runCommandCapture, logProcessing, logSuccess,
            alreadyBuilt: builtCommit !== null, expectedCommit
        })
        : null

    if (signal?.aborted) {
        await frontendArtifact?.cleanupLocal()
        assertActive()
    }

    return {requiredPhpVersion, expectedCommit, frontendArtifact}
}
