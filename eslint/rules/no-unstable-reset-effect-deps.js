const EFFECT_HOOK_NAMES = new Set(['useEffect', 'useLayoutEffect'])

function expressionToPath(node) {
  if (!node) return null
  if (node.type === 'Identifier') return node.name
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.type === 'Identifier'
  ) {
    const objectPath = expressionToPath(node.object)
    if (!objectPath) return null
    return `${objectPath}.${node.property.name}`
  }
  return null
}

function looksLikeEffectHookCall(node) {
  if (node.type !== 'CallExpression') return false
  if (node.callee.type === 'Identifier') {
    return EFFECT_HOOK_NAMES.has(node.callee.name)
  }
  return false
}

function collectResetOwnerPaths(effectFnNode) {
  const ownerPaths = new Set()
  const queue = [effectFnNode.body]
  const seen = new WeakSet()

  while (queue.length > 0) {
    const node = queue.pop()
    if (!node || typeof node !== 'object') continue
    if (seen.has(node)) continue
    seen.add(node)

    if (
      node.type === 'CallExpression' &&
      node.callee.type === 'MemberExpression' &&
      !node.callee.computed &&
      node.callee.property.type === 'Identifier' &&
      node.callee.property.name === 'reset'
    ) {
      const ownerPath = expressionToPath(node.callee.object)
      if (ownerPath) ownerPaths.add(ownerPath)
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent') continue
      if (!value || typeof value !== 'object') continue
      if (Array.isArray(value)) {
        for (const item of value) queue.push(item)
        continue
      }
      queue.push(value)
    }
  }

  return ownerPaths
}

function pathsOverlap(ownerPath, dependencyPath) {
  return (
    ownerPath === dependencyPath ||
    ownerPath.startsWith(`${dependencyPath}.`) ||
    dependencyPath.startsWith(`${ownerPath}.`)
  )
}

const noUnstableResetEffectDepsRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow unstable reset-owner dependencies in effects that call reset().',
    },
    schema: [],
    messages: {
      unstableResetDependency:
        'Effect calls `{{ owner }}.reset()` but also depends on `{{ dependency }}`. Store reset callbacks in stable refs/callbacks and depend on stable values only.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!looksLikeEffectHookCall(node)) return
        if (node.arguments.length < 2) return

        const effectFnNode = node.arguments[0]
        const dependencyArrayNode = node.arguments[1]

        if (
          !effectFnNode ||
          (effectFnNode.type !== 'ArrowFunctionExpression' &&
            effectFnNode.type !== 'FunctionExpression')
        ) {
          return
        }
        if (
          !dependencyArrayNode ||
          dependencyArrayNode.type !== 'ArrayExpression'
        )
          return

        const resetOwnerPaths = collectResetOwnerPaths(effectFnNode)
        if (resetOwnerPaths.size === 0) return

        for (const dependencyNode of dependencyArrayNode.elements) {
          if (!dependencyNode) continue
          const dependencyPath = expressionToPath(dependencyNode)
          if (!dependencyPath) continue

          for (const ownerPath of resetOwnerPaths) {
            if (!pathsOverlap(ownerPath, dependencyPath)) continue
            context.report({
              node: dependencyNode,
              messageId: 'unstableResetDependency',
              data: {
                owner: ownerPath,
                dependency: dependencyPath,
              },
            })
            break
          }
        }
      },
    }
  },
}

export default noUnstableResetEffectDepsRule
