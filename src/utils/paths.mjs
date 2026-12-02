import fs from 'node:fs/promises'
import path from 'node:path'

import {
  currentDeploymentTargetStateDir,
  PENDING_TASKS_FILE,
  PROJECT_CONFIG_DIR,
  PROJECT_LOCK_FILE
} from '../application/deploy/deployment-target-state.mjs'

export {PENDING_TASKS_FILE, PROJECT_CONFIG_DIR, PROJECT_LOCK_FILE}
export const PROJECT_CONFIG_FILE = 'config.json'

export async function ensureDirectory(dirPath) {
  await fs.mkdir(dirPath, { recursive: true })
}

export function getProjectConfigDir(rootDir) {
  return path.join(rootDir, PROJECT_CONFIG_DIR)
}

export function getProjectConfigPath(rootDir) {
  return path.join(rootDir, PROJECT_CONFIG_DIR, PROJECT_CONFIG_FILE)
}

export function getDeploymentStateDir(rootDir) {
  return currentDeploymentTargetStateDir(rootDir) ?? getProjectConfigDir(rootDir)
}

export function getPendingTasksPath(rootDir) {
  return path.join(getDeploymentStateDir(rootDir), PENDING_TASKS_FILE)
}

export function getLockFilePath(rootDir) {
  return path.join(getDeploymentStateDir(rootDir), PROJECT_LOCK_FILE)
}

