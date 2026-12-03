const TEXT_NODE = 3

function nextTextNode(root: Node, node: Node, includeSelf: boolean): Text | null {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  walker.currentNode = node
  if (includeSelf && node.nodeType === TEXT_NODE) return node as Text
  return walker.nextNode() as Text | null
}

function previousTextNode(root: Node, node: Node, includeSelf: boolean): Text | null {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  walker.currentNode = node
  if (includeSelf && node.nodeType === TEXT_NODE) return node as Text
  return walker.previousNode() as Text | null
}

function boundaryNode(container: Node, offset: number, fromEnd: boolean): { node: Node; includeSelf: boolean } | null {
  if (container.nodeType === TEXT_NODE) return { node: container, includeSelf: true }
  const childCount = container.childNodes.length
  if (fromEnd) {
    if (offset > 0) {
      let current: Node = container.childNodes[Math.min(offset - 1, childCount - 1)]
      while (current.lastChild) current = current.lastChild
      return { node: current, includeSelf: true }
    }
    return { node: container, includeSelf: false }
  }
  if (offset < childCount) {
    return { node: container.childNodes[offset], includeSelf: true }
  }
  // Pointing past the last child of `container`: walk past its subtree.
  let cursor: Node | null = container
  while (cursor) {
    if (cursor.nextSibling) return { node: cursor.nextSibling, includeSelf: true }
    cursor = cursor.parentNode
  }
  return null
}

function findFirstTextInRange(range: Range): { node: Text; offset: number } | null {
  const { startContainer, startOffset } = range
  if (startContainer.nodeType === TEXT_NODE) {
    const text = startContainer as Text
    if (startOffset < text.data.length) return { node: text, offset: startOffset }
  }
  const root = range.commonAncestorContainer.ownerDocument?.documentElement
    ?? range.commonAncestorContainer
  const start = startContainer.nodeType === TEXT_NODE
    ? { node: startContainer, includeSelf: false }
    : boundaryNode(startContainer, startOffset, false)
  if (!start) return null
  let candidate = nextTextNode(root, start.node, start.includeSelf)
  while (candidate) {
    if (candidate.data.length > 0 && range.intersectsNode(candidate)) {
      const offset = candidate === startContainer ? startOffset : 0
      if (offset < candidate.data.length) return { node: candidate, offset }
    }
    if (range.comparePoint(candidate, 0) > 0) break
    candidate = nextTextNode(root, candidate, false)
  }
  return null
}

function findLastTextInRange(range: Range): { node: Text; offset: number } | null {
  const { endContainer, endOffset } = range
  if (endContainer.nodeType === TEXT_NODE) {
    const text = endContainer as Text
    if (endOffset > 0) return { node: text, offset: endOffset }
  }
  const root = range.commonAncestorContainer.ownerDocument?.documentElement
    ?? range.commonAncestorContainer
  const end = endContainer.nodeType === TEXT_NODE
    ? { node: endContainer, includeSelf: false }
    : boundaryNode(endContainer, endOffset, true)
  if (!end) return null
  let candidate = previousTextNode(root, end.node, end.includeSelf)
  while (candidate) {
    if (candidate.data.length > 0 && range.intersectsNode(candidate)) {
      const offset = candidate === endContainer ? endOffset : candidate.data.length
      if (offset > 0) return { node: candidate, offset }
    }
    if (range.comparePoint(candidate, candidate.data.length) < 0) break
    candidate = previousTextNode(root, candidate, false)
  }
  return null
}

/**
 * Snaps element-node (or empty boundary) range endpoints onto inner Text nodes
 * so epubcfi.js always emits character offsets instead of dropping element offsets.
 */
export function normalizeSelectionRange(range: Range): Range {
  if (range.collapsed) return range
  const startIsText = range.startContainer.nodeType === TEXT_NODE
    && range.startOffset < (range.startContainer as Text).data.length
  const endIsText = range.endContainer.nodeType === TEXT_NODE
    && range.endOffset > 0
  if (startIsText && endIsText) return range

  const start = findFirstTextInRange(range)
  const end = findLastTextInRange(range)
  if (!start || !end) return range

  const doc = range.startContainer.ownerDocument ?? range.endContainer.ownerDocument
  if (!doc) return range
  const normalized = doc.createRange()
  try {
    normalized.setStart(start.node, start.offset)
    normalized.setEnd(end.node, end.offset)
  } catch {
    return range
  }
  if (normalized.collapsed || !normalized.toString().trim()) return range
  return normalized
}
