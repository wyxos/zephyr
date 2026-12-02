import {beforeEach, describe, expect, it, vi} from 'vitest'

import {prepareDeploymentArtifacts} from '#src/application/deploy/prepare-deployment-artifacts.mjs'

const {prepareLocalDeployment, prepareLocalFrontendArtifact, prepareDeploymentRelease} = vi.hoisted(() => ({
    prepareLocalDeployment: vi.fn(),
    prepareLocalFrontendArtifact: vi.fn(),
    prepareDeploymentRelease: vi.fn()
}))

vi.mock('#src/application/deploy/prepare-local-deployment.mjs', () => ({prepareLocalDeployment}))
vi.mock('#src/application/deploy/frontend-artifact.mjs', () => ({prepareLocalFrontendArtifact}))
vi.mock('#src/application/deploy/prepare-release.mjs', () => ({prepareDeploymentRelease}))

describe('shared deployment preparation', () => {
    const config = {branch: 'development'}
    const expectedCommit = 'a'.repeat(40)
    const frontendArtifact = {commit: expectedCommit, cleanupLocal: vi.fn()}
    const rootDir = '/repo'

    function context() {
        return {
            executionMode: {skipVersioning: true, frontendBuildStrategy: 'local-artifact'},
            runCommandCapture: vi.fn().mockResolvedValue(expectedCommit)
        }
    }

    beforeEach(() => {
        vi.resetAllMocks()
        prepareLocalDeployment.mockResolvedValue({isLaravel: true, requiredPhpVersion: '8.5.0'})
        prepareDeploymentRelease.mockResolvedValue({expectedCommit})
        prepareLocalFrontendArtifact.mockResolvedValue(frontendArtifact)
    })

    it('packages the build already used by the local Laravel tests', async () => {
        prepareLocalDeployment.mockImplementation(async (_config, {onFrontendBuilt}) => {
            await onFrontendBuilt()
            return {isLaravel: true, requiredPhpVersion: '8.5.0'}
        })

        const result = await prepareDeploymentArtifacts(config, {rootDir, context: context()})

        expect(prepareLocalDeployment).toHaveBeenCalledOnce()
        expect(prepareDeploymentRelease).toHaveBeenCalledOnce()
        expect(prepareDeploymentRelease).toHaveBeenCalledWith(expect.objectContaining({requireExactCommit: true}))
        expect(prepareLocalFrontendArtifact).toHaveBeenCalledWith(expect.objectContaining({alreadyBuilt: true, expectedCommit}))
        expect(result).toEqual({requiredPhpVersion: '8.5.0', expectedCommit, frontendArtifact})
    })

    it('builds and packages once when local tests did not build', async () => {
        await prepareDeploymentArtifacts(config, {rootDir, context: context()})

        expect(prepareLocalFrontendArtifact).toHaveBeenCalledOnce()
        expect(prepareLocalFrontendArtifact).toHaveBeenCalledWith(expect.objectContaining({alreadyBuilt: false, expectedCommit}))
    })

    it('refuses to package a build from a different commit', async () => {
        prepareLocalDeployment.mockImplementation(async (_config, {onFrontendBuilt}) => {
            await onFrontendBuilt()
            return {isLaravel: true, requiredPhpVersion: '8.5.0'}
        })
        const ctx = context()
        ctx.runCommandCapture.mockResolvedValue('b'.repeat(40))

        await expect(prepareDeploymentArtifacts(config, {rootDir, context: ctx})).rejects.toMatchObject({
            code: 'ZEPHYR_RELEASE_COMMIT_CHANGED'
        })
        expect(prepareLocalFrontendArtifact).not.toHaveBeenCalled()
    })
})
