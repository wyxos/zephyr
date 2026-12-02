import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {parseCliOptions, validateCliOptions} from '#src/cli/options.mjs'
import {createHostStepScheduler, runParallelDeploymentGroup, withProjectDeploymentLease} from '#src/application/deploy/run-parallel-deployment-group.mjs'

describe('parallel deployment groups', () => {
    let rootDir

    beforeEach(async () => {
        rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zephyr-parallel-test-'))
    })

    afterEach(async () => {
        await fs.rm(rootDir, {recursive: true, force: true})
    })

    function groupOptions() {
        const presetNames = ['v1', 'v2', 'v3', 'v4']
        const prepare = vi.fn(async () => ({
            expectedCommit: 'a'.repeat(40),
            frontendArtifact: {cleanupLocal: vi.fn()}
        }))
        const appContext = {emitEvent: vi.fn(), logError: vi.fn()}

        return {
            rootDir, jobs: 4, presetNames, prepare, appContext,
            resolvePreset: async ({presetName, appContext}) => {
                const targetExecutionMode = {skipVersioning: true, frontendBuildStrategy: 'local-artifact'}
                appContext.executionMode = targetExecutionMode
                return {
                    deploymentConfig: {branch: 'development', serverIp: '127.0.0.1', projectPath: `/apps/${presetName}`},
                    targetExecutionMode
                }
            }
        }
    }

    it('validates an explicit non-interactive group jobs option', () => {
        const args = ['--non-interactive', '--group', 'Development']
        const options = parseCliOptions([...args, '--jobs', '4'])
        expect(options.jobs).toBe(4)
        expect(() => validateCliOptions(options)).not.toThrow()
        expect(() => validateCliOptions(parseCliOptions([...args, '--jobs', '2.5']))).toThrow('positive integer')
        expect(() => validateCliOptions(parseCliOptions(['--preset', 'Development', '--jobs', '4']))).toThrow('require a non-interactive')
    })

    it('prepares once before launching all four targets and reports a target failure after the others finish', async () => {
        const options = groupOptions()
        const started = []
        let releaseTargets
        const allStarted = new Promise(resolve => { releaseTargets = resolve })
        const completed = []

        await expect(runParallelDeploymentGroup({...options, deploy: async (config, {prepared}) => {
            expect(options.prepare).toHaveBeenCalledOnce()
            expect(prepared.expectedCommit).toBe('a'.repeat(40))
            started.push(config.projectPath)
            if (started.length === 4) releaseTargets()
            await allStarted
            if (config.projectPath.endsWith('/v2')) throw Object.assign(new Error('simulated failure'), {code: 'TEST_FAILURE'})
            completed.push(config.projectPath)
        }})).rejects.toMatchObject({code: 'ZEPHYR_GROUP_FAILED'})

        expect(completed).toHaveLength(3)
        const artifact = (await options.prepare.mock.results[0].value).frontendArtifact
        expect(artifact.cleanupLocal).toHaveBeenCalledOnce()
        expect(options.appContext.emitEvent).toHaveBeenCalledWith('group_completed', expect.objectContaining({
            data: {
                expectedCommit: 'a'.repeat(40),
                targets: [
                    {presetName: 'v1', status: 'succeeded'},
                    {presetName: 'v2', status: 'failed', code: 'TEST_FAILURE'},
                    {presetName: 'v3', status: 'succeeded'},
                    {presetName: 'v4', status: 'succeeded'}
                ]
            }
        }))
    })

    it('limits heavy host work and serializes database work on the same host', async () => {
        const schedule = createHostStepScheduler()
        let heavy = 0
        let peak = 0
        const work = async () => {
            heavy += 1
            peak = Math.max(peak, heavy)
            await Promise.resolve()
            heavy -= 1
        }
        await Promise.all(Array.from({length: 4}, () => schedule('dev', 'Install Composer dependencies', work)))
        expect(peak).toBe(2)
        peak = 0
        await Promise.all(Array.from({length: 4}, () => schedule('dev', 'Run database migrations', work)))
        expect(peak).toBe(1)
    })

    it('rejects two dispatches in the same checkout while allowing a later release', async () => {
        await withProjectDeploymentLease(rootDir, async () => {
            await expect(withProjectDeploymentLease(rootDir, vi.fn())).rejects.toMatchObject({
                code: 'ZEPHYR_PROJECT_DEPLOYMENT_BUSY'
            })
        })
        await expect(withProjectDeploymentLease(rootDir, async () => 'ready')).resolves.toBe('ready')
    })
})
