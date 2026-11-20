import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {afterEach, describe, expect, it, vi} from 'vitest'

import {
    commitLintingChanges,
    hasStagedChanges,
    resolveSupportedLintCommands,
    runBuild,
    runLinting
} from '#src/deploy/preflight.mjs'

describe('deploy/preflight', () => {
    let rootDir

    afterEach(async () => {
        if (rootDir) {
            await rm(rootDir, {recursive: true, force: true})
            rootDir = null
        }
    })

    it('does not treat unstaged-only porcelain output as staged changes', () => {
        expect(hasStagedChanges(' M tests/Browser/AirConJourneyFlowTest.php')).toBe(false)
        expect(hasStagedChanges('M  tests/Browser/AirConJourneyFlowTest.php')).toBe(true)
    })

    it('stages tracked lint fixes before committing when changes are only unstaged', async () => {
        const getGitStatus = vi.fn()
            .mockResolvedValueOnce(' M tests/Browser/AirConJourneyFlowTest.php')
            .mockResolvedValueOnce('M  tests/Browser/AirConJourneyFlowTest.php')
        const runCommand = vi.fn()
        const logProcessing = vi.fn()
        const logSuccess = vi.fn()

        const committed = await commitLintingChanges('/repo/demo', {
            getGitStatus,
            runCommand,
            logProcessing,
            logSuccess
        })

        expect(committed).toBe(true)
        expect(runCommand).toHaveBeenNthCalledWith(1, 'git', ['add', '-u'], {cwd: '/repo/demo'})
        expect(runCommand).toHaveBeenNthCalledWith(2, 'git', ['commit', '-m', 'style: apply linting fixes'], {
            cwd: '/repo/demo'
        })
        expect(logProcessing).toHaveBeenCalledWith('Committing linting changes...')
        expect(logSuccess).toHaveBeenCalledWith('Linting changes committed.')
    })

    it('can bypass git hooks when committing lint fixes', async () => {
        const getGitStatus = vi.fn().mockResolvedValueOnce('M  tests/Browser/AirConJourneyFlowTest.php')
        const runCommand = vi.fn()

        await commitLintingChanges('/repo/demo', {
            getGitStatus,
            runCommand,
            logProcessing: vi.fn(),
            logSuccess: vi.fn(),
            skipGitHooks: true
        })

        expect(runCommand).toHaveBeenNthCalledWith(
            1,
            'git',
            ['commit', '--no-verify', '-m', 'style: apply linting fixes'],
            {cwd: '/repo/demo'}
        )
    })

    it('supports package.json lint when Pint is absent', async () => {
        rootDir = await mkdtemp(join(tmpdir(), 'zephyr-preflight-'))
        await writeFile(join(rootDir, 'package.json'), JSON.stringify({
            scripts: {
                lint: 'eslint .'
            }
        }, null, 2))

        await expect(resolveSupportedLintCommands(rootDir, {
            commandExists: vi.fn().mockReturnValue(true)
        })).resolves.toEqual([{
            type: 'npm',
            command: 'npm',
            args: ['run', 'lint'],
            label: 'npm lint'
        }])
    })

    it('supports Laravel Pint when npm lint is absent', async () => {
        rootDir = await mkdtemp(join(tmpdir(), 'zephyr-preflight-'))
        await mkdir(join(rootDir, 'vendor', 'bin'), {recursive: true})
        await writeFile(join(rootDir, 'vendor', 'bin', 'pint'), '')

        await expect(resolveSupportedLintCommands(rootDir, {
            commandExists: vi.fn().mockImplementation((command) => command === 'php')
        })).resolves.toEqual([{
            type: 'pint',
            command: 'php',
            args: ['vendor/bin/pint'],
            label: 'Laravel Pint'
        }])
    })

    it('returns no commands when neither lint tool is available', async () => {
        rootDir = await mkdtemp(join(tmpdir(), 'zephyr-preflight-'))

        await expect(resolveSupportedLintCommands(rootDir, {
            commandExists: vi.fn().mockReturnValue(true)
        })).resolves.toEqual([])
    })

    it.each([
        ['both tools', {}, ['npm', 'php']],
        ['Pint only', {skipNpmLint: true}, ['php']],
        ['npm lint only', {skipPint: true}, ['npm']],
        ['neither tool', {skipNpmLint: true, skipPint: true}, []]
    ])('runs %s according to the lint policy', async (_, policy, expected) => {
        rootDir = await mkdtemp(join(tmpdir(), 'zephyr-preflight-'))
        await writeFile(join(rootDir, 'package.json'), JSON.stringify({scripts: {lint: 'eslint .'}}))
        await mkdir(join(rootDir, 'vendor', 'bin'), {recursive: true})
        await writeFile(join(rootDir, 'vendor', 'bin', 'pint'), '')

        const lintCommands = await resolveSupportedLintCommands(rootDir, {
            ...policy,
            commandExists: command => expected.includes(command)
        })
        const runCommand = vi.fn()

        await expect(runLinting(rootDir, {runCommand, lintCommands})).resolves.toBe(expected.length > 0)
        expect(runCommand.mock.calls).toEqual(expected.map(command => [
            command,
            command === 'npm' ? ['run', 'lint'] : ['vendor/bin/pint'],
            {cwd: rootDir, capture: true}
        ]))
    })

    it('requires PHP when installed Pint is enabled alongside npm lint', async () => {
        rootDir = await mkdtemp(join(tmpdir(), 'zephyr-preflight-'))
        await writeFile(join(rootDir, 'package.json'), JSON.stringify({scripts: {lint: 'eslint .'}}))
        await mkdir(join(rootDir, 'vendor', 'bin'), {recursive: true})
        await writeFile(join(rootDir, 'vendor', 'bin', 'pint'), '')

        await expect(resolveSupportedLintCommands(rootDir, {
            commandExists: command => command === 'npm'
        })).rejects.toThrow('Laravel Pint is present but PHP is not available')
    })

    it('runs npm lint with captured output on success', async () => {
        const runCommand = vi.fn().mockResolvedValue(undefined)
        const logProcessing = vi.fn()
        const logSuccess = vi.fn()

        await expect(runLinting('/repo/demo', {
            runCommand,
            logProcessing,
            logSuccess,
            commandExists: vi.fn(),
            lintCommands: [{
                type: 'npm',
                command: 'npm',
                args: ['run', 'lint'],
                label: 'npm lint'
            }]
        })).resolves.toBe(true)

        expect(runCommand).toHaveBeenCalledWith('npm', ['run', 'lint'], {
            cwd: '/repo/demo',
            capture: true
        })
        expect(logProcessing).toHaveBeenCalledWith('Running npm lint...')
        expect(logSuccess).toHaveBeenCalledWith('Linting completed.')
    })

    it('surfaces captured lint output on failure', async () => {
        const lintError = new Error('npm exited with code 1')
        lintError.stdout = 'stdout details'
        lintError.stderr = 'stderr details'

        await expect(runLinting('/repo/demo', {
            runCommand: vi.fn().mockRejectedValue(lintError),
            logProcessing: vi.fn(),
            logSuccess: vi.fn(),
            commandExists: vi.fn(),
            lintCommands: [{
                type: 'npm',
                command: 'npm',
                args: ['run', 'lint'],
                label: 'npm lint'
            }]
        })).rejects.toThrow(
            'Linting failed. Fix lint failures before deploying.\n' +
            'npm exited with code 1\n' +
            '[stdout]\n' +
            'stdout details\n' +
            '[stderr]\n' +
            'stderr details'
        )
    })

    it('runs frontend builds with captured output on success', async () => {
        const runCommand = vi.fn().mockResolvedValue(undefined)
        const logProcessing = vi.fn()
        const logSuccess = vi.fn()

        await expect(runBuild('/repo/demo', {
            runCommand,
            logProcessing,
            logSuccess,
            commandExists: vi.fn(),
            buildCommand: {
                type: 'npm',
                command: 'npm',
                args: ['run', 'build'],
                label: 'npm build'
            }
        })).resolves.toBe(true)

        expect(runCommand).toHaveBeenCalledWith('npm', ['run', 'build'], {
            cwd: '/repo/demo',
            capture: true
        })
        expect(logProcessing).toHaveBeenCalledWith('Running local frontend build...')
        expect(logSuccess).toHaveBeenCalledWith('Local frontend build completed.')
    })
})
