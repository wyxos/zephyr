import fs from 'node:fs/promises'
import path from 'node:path'

import {gitCommitArgs} from '../utils/git-hooks.mjs'
import {formatCommandError} from '../utils/command.mjs'

export async function hasPrePushHook(rootDir) {
  const hookPaths = [
    path.join(rootDir, '.git', 'hooks', 'pre-push'),
    path.join(rootDir, '.husky', 'pre-push'),
    path.join(rootDir, '.githooks', 'pre-push')
  ]

  for (const hookPath of hookPaths) {
    try {
      await fs.access(hookPath)
      const stats = await fs.stat(hookPath)
      if (stats.isFile()) {
        return true
      }
    } catch {
      // Hook doesn't exist at this path, continue checking
    }
  }

  return false
}

async function readPackageJson(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json')
  const raw = await fs.readFile(packageJsonPath, 'utf8')
  return JSON.parse(raw)
}

export async function hasLintScript(rootDir) {
  try {
    const packageJson = await readPackageJson(rootDir)
    return packageJson.scripts && typeof packageJson.scripts.lint === 'string'
  } catch {
    return false
  }
}

export async function hasBuildScript(rootDir) {
  try {
    const packageJson = await readPackageJson(rootDir)
    return packageJson.scripts && typeof packageJson.scripts.build === 'string'
  } catch {
    return false
  }
}

export async function hasLaravelPint(rootDir) {
  try {
    const pintPath = path.join(rootDir, 'vendor', 'bin', 'pint')
    await fs.access(pintPath)
    const stats = await fs.stat(pintPath)
    return stats.isFile()
  } catch {
    return false
  }
}

export async function resolveSupportedLintCommands(rootDir, {
  commandExists,
  skipNpmLint = false,
  skipPint = false
} = {}) {
  const commands = []

  if (!skipNpmLint && await hasLintScript(rootDir)) {
    if (commandExists && !commandExists('npm')) {
      throw new Error(
        'Release cannot run because `npm run lint` is configured but npm is not available in PATH.\n' +
        'Install npm or fix your PATH before releasing.'
      )
    }

    commands.push({
      type: 'npm',
      command: 'npm',
      args: ['run', 'lint'],
      label: 'npm lint'
    })
  }

  if (!skipPint && await hasLaravelPint(rootDir)) {
    if (commandExists && !commandExists('php')) {
      throw new Error(
        'Release cannot run because Laravel Pint is present but PHP is not available in PATH.\n' +
        'Zephyr requires `php vendor/bin/pint` to run successfully before deployment.'
      )
    }

    commands.push({
      type: 'pint',
      command: 'php',
      args: ['vendor/bin/pint'],
      label: 'Laravel Pint'
    })
  }

  return commands
}

export async function resolveSupportedBuildCommand(rootDir, {commandExists} = {}) {
  const hasNpmBuild = await hasBuildScript(rootDir)

  if (!hasNpmBuild) {
    return null
  }

  if (commandExists && !commandExists('npm')) {
    throw new Error(
      'Release cannot run because `npm run build` is configured but npm is not available in PATH.\n' +
      'Install npm or fix your PATH before deploying.'
    )
  }

  return {
    type: 'npm',
    command: 'npm',
    args: ['run', 'build'],
    label: 'npm build'
  }
}

export async function runLinting(rootDir, {
  runCommand,
  logProcessing,
  logSuccess,
  commandExists,
  lintCommands = null
} = {}) {
  const commands = lintCommands ?? await resolveSupportedLintCommands(rootDir, {commandExists})

  for (const lint of commands) {
    logProcessing?.(`Running ${lint.label}...`)
    try {
      await runCommand(lint.command, lint.args, {cwd: rootDir, capture: true})
    } catch (error) {
      const message = lint.type === 'pint'
        ? 'Laravel Pint failed. Fix formatting failures before deploying.'
        : 'Linting failed. Fix lint failures before deploying.'
      throw new Error(`${message}\n${formatCommandError(error)}`)
    }
    logSuccess?.(lint.type === 'pint' ? 'Laravel Pint completed.' : 'Linting completed.')
  }

  return commands.length > 0
}

export async function runBuild(rootDir, {
  runCommand,
  logProcessing,
  logSuccess,
  commandExists,
  buildCommand = null
} = {}) {
  const selectedBuildCommand = buildCommand ?? await resolveSupportedBuildCommand(rootDir, {commandExists})

  if (selectedBuildCommand === null) {
    return false
  }

  logProcessing?.('Running local frontend build...')
  await runCommand(selectedBuildCommand.command, selectedBuildCommand.args, {cwd: rootDir, capture: true})
  logSuccess?.('Local frontend build completed.')
  return true
}

export function hasStagedChanges(statusOutput) {
  if (!statusOutput || statusOutput.length === 0) {
    return false
  }

  const lines = statusOutput.split('\n').filter((line) => line.trim().length > 0)

  return lines.some((line) => {
    const firstChar = line[0]
    return firstChar && firstChar !== ' ' && firstChar !== '?'
  })
}

export async function commitLintingChanges(rootDir, {
  getGitStatus,
  runCommand,
  logProcessing,
  logSuccess,
  skipGitHooks = false
} = {}) {
  const status = await getGitStatus(rootDir)

  if (!hasStagedChanges(status)) {
    await runCommand('git', ['add', '-u'], { cwd: rootDir })
    const newStatus = await getGitStatus(rootDir)
    if (!hasStagedChanges(newStatus)) {
      return false
    }
  }

  logProcessing?.('Committing linting changes...')
  await runCommand('git', gitCommitArgs(['-m', 'style: apply linting fixes'], {skipGitHooks}), { cwd: rootDir })
  logSuccess?.('Linting changes committed.')
  return true
}

export async function isLocalLaravelProject(rootDir) {
  try {
    const artisanPath = path.join(rootDir, 'artisan')
    const composerPath = path.join(rootDir, 'composer.json')

    await fs.access(artisanPath)
    const composerContent = await fs.readFile(composerPath, 'utf8')
    const composerJson = JSON.parse(composerContent)

    return (
      composerJson.require &&
      typeof composerJson.require === 'object' &&
      'laravel/framework' in composerJson.require
    )
  } catch {
    return false
  }
}
