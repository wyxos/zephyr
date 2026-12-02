import {randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {currentDeploymentTargetStateDir} from '../application/deploy/deployment-target-state.mjs'
import {ensureDirectory, getDeploymentStateDir} from './paths.mjs'

let legacyLogFilePath = null
const targetLogFilePaths = new Map()

export async function getLogFilePath(rootDir) {
  const stateDir = getDeploymentStateDir(rootDir)
  const targetDir = currentDeploymentTargetStateDir(rootDir)
  const existingPath = targetDir ? targetLogFilePaths.get(targetDir) : legacyLogFilePath
  if (existingPath) return existingPath

  const dateStr = new Date().toISOString().replace(/:/g, '-').replace(/\..+/, '')
  const logFilePath = path.join(stateDir, targetDir ? `${dateStr}-${randomUUID()}.log` : `${dateStr}.log`)
  const ready = ensureDirectory(stateDir).then(() => logFilePath)
  if (targetDir) targetLogFilePaths.set(targetDir, ready)
  else legacyLogFilePath = ready

  try {
    return await ready
  } catch (error) {
    if (targetDir && targetLogFilePaths.get(targetDir) === ready) targetLogFilePaths.delete(targetDir)
    else if (!targetDir && legacyLogFilePath === ready) legacyLogFilePath = null
    throw error
  }
}

export async function writeToLogFile(rootDir, message) {
  const logPath = await getLogFilePath(rootDir)
  const timestamp = new Date().toISOString()
  await fs.appendFile(logPath, `${timestamp} - ${message}\n`)
}

export async function closeLogFile() {
  const targetDir = currentDeploymentTargetStateDir()
  if (targetDir) targetLogFilePaths.delete(targetDir)
  else legacyLogFilePath = null
}

export async function cleanupOldLogs(rootDir) {
  const configDir = getDeploymentStateDir(rootDir)

  try {
    const files = await fs.readdir(configDir)
    const logFiles = files
      .filter((file) => file.endsWith('.log'))
      .map((file) => ({
        name: file,
        path: path.join(configDir, file)
      }))

    if (logFiles.length <= 3) {
      return
    }

    const filesWithStats = await Promise.all(
      logFiles.map(async (file) => {
        const stats = await fs.stat(file.path)
        return {
          ...file,
          mtime: stats.mtime
        }
      })
    )

    filesWithStats.sort((a, b) => b.mtime - a.mtime)

    const filesToDelete = filesWithStats.slice(3)

    for (const file of filesToDelete) {
      try {
        await fs.unlink(file.path)
      } catch (_error) {
        // Ignore errors when deleting old logs
      }
    }
  } catch (error) {
    // Ignore errors during log cleanup
    if (error.code !== 'ENOENT') {
      // Only log if it's not a "directory doesn't exist" error
    }
  }
}

