import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const PROJECT_CONFIG_DIR = '.zephyr'
export const PROJECT_LOCK_FILE = 'deploy.lock'
export const PENDING_TASKS_FILE = 'pending-tasks.json'
const targetState = new AsyncLocalStorage()

export function getDeploymentTargetStateDir(rootDir, config) {
    const projectPath = path.posix.normalize(config.projectPath || '.')
    const target = [
        String(config.serverIp || config.sshAlias || config.serverName).toLowerCase(),
        config.sshPort || 22,
        path.posix.isAbsolute(projectPath) ? '' : (config.sshUser || ''),
        projectPath
    ]
    const key = createHash('sha256').update(JSON.stringify(target)).digest('hex')

    return path.join(path.resolve(rootDir), PROJECT_CONFIG_DIR, 'targets', key)
}

export function withDeploymentTargetState(rootDir, config, callback) {
    return targetState.run({
        rootDir: path.resolve(rootDir),
        directory: getDeploymentTargetStateDir(rootDir, config)
    }, callback)
}

export function currentDeploymentTargetStateDir(rootDir) {
    const scope = targetState.getStore()

    if (rootDir === undefined || scope?.rootDir === path.resolve(rootDir)) return scope?.directory

    return undefined
}

export async function hasDeploymentTargetState(rootDir, config) {
    const directory = getDeploymentTargetStateDir(rootDir, config)
    for (const filename of [PENDING_TASKS_FILE, PROJECT_LOCK_FILE]) {
        try {
            await fs.access(path.join(directory, filename))
            return true
        } catch (error) {
            if (error.code !== 'ENOENT') throw error
        }
    }

    return false
}
