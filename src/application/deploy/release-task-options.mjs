function quoteShell(value) {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

export function normalizeDeploymentTasks(deployment = {}) {
  if (!deployment || typeof deployment !== 'object' || Array.isArray(deployment)) {
    throw new Error('Deployment task options must be an object.')
  }
  const packageManager = deployment.packageManager ?? 'npm'
  if (!['npm', 'pnpm'].includes(packageManager)) {
    throw new Error('Deployment packageManager must be npm or pnpm.')
  }
  for (const field of ['publishShiftAssets', 'optimizeCaches', 'restartSsr', 'linkStorage', 'restartReverb', 'keepMaintenanceOnFailure']) {
    if (deployment[field] !== undefined && typeof deployment[field] !== 'boolean') {
      throw new Error(`Deployment ${field} must be a boolean.`)
    }
  }
  const healthChecks = deployment.healthChecks ?? []
  if (!Array.isArray(healthChecks) || healthChecks.some(check =>
    !check || typeof check.label !== 'string' || !check.label.trim() ||
    typeof check.command !== 'string' || !check.command.trim())) {
    throw new Error('Deployment healthChecks must contain a label and command for each check.')
  }
  return {
    packageManager,
    publishShiftAssets: deployment.publishShiftAssets === true,
    optimizeCaches: deployment.optimizeCaches === true,
    restartSsr: deployment.restartSsr === true,
    linkStorage: deployment.linkStorage === true,
    restartReverb: deployment.restartReverb === true,
    keepMaintenanceOnFailure: deployment.keepMaintenanceOnFailure === true,
    healthChecks: healthChecks.map(({label, command}) => ({label, command}))
  }
}

export function createReleasePullCommand(branch, expectedCommit = null, {laravelMaintenance = false} = {}) {
  if (expectedCommit === null) {
    return `git pull origin ${branch}`
  }
  if (typeof expectedCommit !== 'string' || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(expectedCommit)) {
    throw new Error('Expected release commit must be a full hexadecimal Git commit hash.')
  }
  if (typeof branch !== 'string' || !branch || branch.startsWith('-') || /[\\\s]/.test(branch)) {
    throw new Error('Release branch is invalid.')
  }
  const quotedBranch = quoteShell(branch)
  // Laravel's prerendered maintenance response can be untracked during this step.
  const cleanCheckout = laravelMaintenance
    ? `zephyr_status=$(git status --porcelain --untracked-files=no) && test -z "$zephyr_status" && zephyr_untracked=$(git ls-files --others --exclude-standard -- . ':(exclude,top,literal)storage/framework/maintenance.php') && test -z "$zephyr_untracked"`
    : `zephyr_status=$(git status --porcelain) && test -z "$zephyr_status"`
  return `test "$(git symbolic-ref --quiet --short HEAD)" = ${quotedBranch} && ${cleanCheckout} && git fetch origin ${quotedBranch} && test "$(git rev-parse FETCH_HEAD)" = ${expectedCommit} && git merge --ff-only ${expectedCommit} && test "$(git rev-parse HEAD)" = ${expectedCommit} || { echo "Remote branch or clean checkout does not match the verified release commit ${expectedCommit}; inspect before retrying." >&2; exit 1; }`
}
