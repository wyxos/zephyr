import {EventEmitter} from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {
    getDeploymentTargetStateDir,
    hasDeploymentTargetState,
    withDeploymentTargetState
} from '#src/application/deploy/deployment-target-state.mjs'
import {createAbnormalExitGuard, withDeploymentGroupRecovery} from '#src/application/deploy/deployment-recovery.mjs'
import {loadPendingTasksSnapshot, savePendingTasksSnapshot} from '#src/deploy/snapshots.mjs'
import {acquireLocalLock, releaseLocalLock} from '#src/deploy/locks.mjs'
import {closeLogFile, getLogFilePath, writeToLogFile} from '#src/utils/log-file.mjs'
import {getLockFilePath, getPendingTasksPath, getProjectConfigPath} from '#src/utils/paths.mjs'

const target = {serverIp: '192.0.2.1', projectPath: '/srv/apps/one', sshUser: 'test', branch: 'development'}
const second = {...target, projectPath: '/srv/apps/two'}

describe('deployment target state', () => {
    let root

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'zephyr-target-state-'))
    })

    afterEach(async () => {
        await fs.rm(root, {recursive: true, force: true})
    })

    it('isolates simultaneous targets without relocating their configuration', async () => {
        await savePendingTasksSnapshot(root, {legacy: true})
        await Promise.all([target, second].map(config => withDeploymentTargetState(root, config, async () => {
            const scoped = getDeploymentTargetStateDir(root, config)
            expect(getProjectConfigPath(root)).toBe(path.join(root, '.zephyr/config.json'))
            expect(getPendingTasksPath(root)).toBe(path.join(scoped, 'pending-tasks.json'))
            expect(getLockFilePath(root)).toBe(path.join(scoped, 'deploy.lock'))
            await savePendingTasksSnapshot(root, {application: config.projectPath})
            await acquireLocalLock(root)
            const [firstLog, secondLog] = await Promise.all([
                getLogFilePath(root), getLogFilePath(root), writeToLogFile(root, config.projectPath)
            ])
            expect(firstLog).toBe(secondLog)
            expect(path.dirname(firstLog)).toBe(scoped)
            await closeLogFile()
            await releaseLocalLock(root)
        })))

        expect(await loadPendingTasksSnapshot(root)).toEqual({legacy: true})
        await Promise.all([target, second].map(async config => {
            expect(await hasDeploymentTargetState(root, config)).toBe(true)
            const scoped = getDeploymentTargetStateDir(root, config)
            const log = (await fs.readdir(scoped)).find(file => file.endsWith('.log'))
            const content = await fs.readFile(path.join(scoped, log), 'utf8')
            expect(content).toContain(config.projectPath)
            expect(content).not.toContain(config === target ? second.projectPath : target.projectPath)
        }))
        expect(await hasDeploymentTargetState(root, {...target, projectPath: '/srv/apps/unknown'})).toBe(false)
    })

    it('allows a different preset and branch to find the same app recovery state', () => {
        expect(getDeploymentTargetStateDir(root, target)).toBe(getDeploymentTargetStateDir(root, {
            ...target, branch: 'other', sshAlias: 'other-alias', projectPath: '/srv/apps/temp/../one'
        }))
        expect(getDeploymentTargetStateDir(root, target)).not.toBe(getDeploymentTargetStateDir(root, second))
    })

    it('preserves target context when an ordinary preset interrupts scoped recovery', async () => {
        const processRef = new EventEmitter()
        const cleanup = vi.fn()
        let finished
        const released = new Promise(resolve => { finished = resolve })
        withDeploymentTargetState(root, target, () => createAbnormalExitGuard({
            processRef,
            cleanup: signal => cleanup(signal, getLockFilePath(root)),
            terminate: finished
        }))

        processRef.emit('SIGHUP')
        await released
        expect(cleanup).toHaveBeenCalledWith('SIGHUP', path.join(getDeploymentTargetStateDir(root, target), 'deploy.lock'))
    })

    it('runs all interrupt cleanups in their original target scope and terminates once', async () => {
        const processRef = new EventEmitter()
        const onRecovery = vi.fn()
        const terminate = vi.fn()
        const logWarning = vi.fn()
        let finished
        const released = new Promise(resolve => { finished = resolve })

        await withDeploymentGroupRecovery(async signal => {
            for (const config of [target, second]) {
                withDeploymentTargetState(root, config, () => createAbnormalExitGuard({cleanup: async name => {
                    onRecovery(name, getPendingTasksPath(root))
                    if (config === target) throw new Error('first cleanup failed')
                }}))
            }
            expect(processRef.listenerCount('SIGINT')).toBe(1)
            processRef.emit('SIGINT')
            expect(signal.aborted).toBe(true)
            await released
        }, {
            processRef, logWarning, terminate: signal => {
                terminate(signal)
                finished()
            }
        })

        expect(onRecovery).toHaveBeenCalledTimes(2)
        for (const config of [target, second]) {
            expect(onRecovery).toHaveBeenCalledWith('SIGINT', path.join(getDeploymentTargetStateDir(root, config), 'pending-tasks.json'))
        }
        expect(logWarning).toHaveBeenCalledWith(expect.stringContaining('first cleanup failed'))
        expect(terminate).toHaveBeenCalledTimes(1)
        expect(terminate).toHaveBeenCalledWith('SIGINT')
        expect(processRef.listenerCount('SIGINT')).toBe(0)
    })
})
