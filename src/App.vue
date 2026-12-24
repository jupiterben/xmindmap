<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowDownToLine, ArrowUpFromLine, Check, ChevronDown, ChevronRight, Columns2, Copy, Download,
  FilePlus2, FileText, FolderOpen, GitBranch, Keyboard, ListTree, LoaderCircle, Maximize,
  Minus, Moon, Network, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen,
  Plus, Redo2, Save, SaveAll, Search, Settings2, Sparkles, Sun, Trash2, Undo2, Upload, X,
} from 'lucide-vue-next'
import IconButton from './components/IconButton.vue'
import OutlineTree from './components/OutlineTree.vue'
import NodeInspector from './components/NodeInspector.vue'
import MarkdownPreview from './components/MarkdownPreview.vue'
import NodeIconPicker from './components/NodeIconPicker.vue'
import AiChatPanel from './components/AiChatPanel.vue'
import ShortcutSettings from './components/ShortcutSettings.vue'
import type { AiExpansionTarget, AiMapChange, AiMapContext } from './domain/ai'
import { useWorkspace } from './composables/useWorkspace'
import { useMindMap } from './composables/useMindMap'
import { useUiTheme } from './composables/useUiTheme'
import { flattenTree, safeLink, serializeDocument } from './domain/documents'
import { isRelativeMarkdownPath } from './domain/links'
import { downloadText, exportMarkdown, readDocumentFile } from './domain/files'
import { themes } from './domain/themes'
import { layouts, lineStyles, supportsLineStyle } from './domain/types'
import type { Layout, MindNode, NodeData, ThemeId } from './domain/types'
import type { NodeIcon } from './domain/icons'
import { registerSplitPane } from './engine/splitPanes'
import type { SplitPaneHandle } from './engine/splitPanes'
import { isVsCode, vscode } from './platform/vscode'
import {
  fileBaseName, isDesktop, listenOpenFiles, openDesktopDocument, openDesktopImportFile,
  openExternalUrl, readDesktopTextFile, sameDesktopPath, takePendingOpenFiles,
} from './platform/desktop'
import { useAiShortcut } from './composables/useAiShortcut'
import { useCommandShortcuts } from './composables/useCommandShortcuts'
import { shortcutLabel } from './domain/shortcuts'

const store = useWorkspace()
const { active, workspace, error: storageError, saved, loaded } = store
const { theme: uiTheme, toggle: toggleUiTheme } = useUiTheme()
const canvas = ref<HTMLElement | null>(null)
const message = ref('')
const isError = ref(false)
let messageTimer: ReturnType<typeof setTimeout> | undefined
function notify(text: string, error = false) {
  message.value = text
  isError.value = error
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => { message.value = '' }, error ? 8000 : 3000)
}
const markdownPreview = ref<InstanceType<typeof MarkdownPreview> | null>(null)
function openNodeLink(link: string) {
  if (isRelativeMarkdownPath(link)) {
    void markdownPreview.value?.open(link)
    return
  }
  try {
    const url = safeLink(link)
    if (!/^(https?:|mailto:)/i.test(url)) throw new Error('无法打开链接')
    if (isVsCode) vscode?.postMessage({ type: 'openExternal', url })
    else openExternalUrl(url)
  } catch (reason) {
    notify(reason instanceof Error ? reason.message : '无法打开链接', true)
  }
}
// Split view shows the same document twice: two engines, two independent
// viewports, one tree. Every change is synced to the other pane.
let syncToSecondary: (root: MindNode) => void = () => {}
let syncToPrimary: (root: MindNode) => void = () => {}
const primaryMap = useMindMap(canvas, active, (root) => { if (store.updateRoot(root)) syncToSecondary(root) }, (text) => notify(text, true), openNodeLink)
const primarySelection = primaryMap.selection
const primaryZoom = primaryMap.zoom
const primaryReady = primaryMap.ready

const splitOpen = ref(false)
const splitRatio = ref(0.5)
const focusedPane = ref<'primary' | 'secondary'>('primary')
const secondaryCanvas = ref<HTMLElement | null>(null)
const secondaryMap = useMindMap(secondaryCanvas, active, (root) => { if (store.updateRoot(root)) syncToPrimary(root) }, (text) => notify(text, true), openNodeLink)
const secondaryZoom = secondaryMap.zoom
const secondaryReady = secondaryMap.ready
syncToSecondary = secondaryMap.applyExternal
syncToPrimary = primaryMap.applyExternal

const focusedMap = computed(() => splitOpen.value && focusedPane.value === 'secondary' ? secondaryMap : primaryMap)
const selection = computed(() => focusedMap.value.selection.value)
const ready = computed(() => focusedMap.value.ready.value)
// The primary engine keeps the shared undo history: edits from either pane are
// mirrored into it, so undo/redo always step the whole document.
const canUndo = primaryMap.canUndo
const canRedo = primaryMap.canRedo
// The main toolbar and panels act on the focused pane; the document itself is
// shared by both panes.
const map = {
  engine: computed(() => focusedMap.value.engine.value),
  capture() { primaryMap.capture(); secondaryMap.capture() },
  command(value: 'BACK' | 'FORWARD' | 'REMOVE_NODE' | 'EXPAND_ALL' | 'UNEXPAND_ALL' | 'UP_NODE' | 'DOWN_NODE' | 'MOVE_UP_ONE_LEVEL') {
    if (value === 'BACK' || value === 'FORWARD') primaryMap.command(value)
    else focusedMap.value.command(value)
  },
  insert(kind: 'child' | 'sibling' | 'parent') { focusedMap.value.insert(kind) },
  select(uid: string) { focusedMap.value.select(uid) },
  toggle(uid: string) { focusedMap.value.toggle(uid) },
  editText(uid: string, text: string) { focusedMap.value.editText(uid, text) },
  remove(uid: string) { focusedMap.value.remove(uid) },
  setIcon(icon: NodeIcon) { focusedMap.value.setIcon(icon) },
  clearIcons() { focusedMap.value.clearIcons() },
  style<K extends keyof NodeData>(key: K, value: NodeData[K]) { focusedMap.value.style(key, value) },
  applyStyles(styles: Partial<NodeData>) { focusedMap.value.applyStyles(styles) },
  properties(values: { text: string; note: string; hyperlink: string; tags: string[] }) { focusedMap.value.properties(values) },
  zoomBy(direction: 1 | -1) { focusedMap.value.zoomBy(direction) },
  resetZoom() { focusedMap.value.resetZoom() },
  fit() { focusedMap.value.fit() },
  expansionTarget(previous?: AiExpansionTarget) { return focusedMap.value.expansionTarget(previous) },
  applyExpansion(target: AiExpansionTarget, topics: string[]) { return focusedMap.value.applyExpansion(target, topics) },
  mapContext() { return focusedMap.value.mapContext() },
  applyMapChanges(context: AiMapContext, changes: AiMapChange[]) { focusedMap.value.applyMapChanges(context, changes) },
  exportImage(type: 'svg' | 'png') { return focusedMap.value.exportImage(type) },
}
store.setCapture(map.capture)
const primarySelectedUid = computed(() => primarySelection.value[0]?.uid)
const leftOpen = ref(window.innerWidth > 900)
const rightOpen = ref(false)
const query = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const exportMenu = ref<HTMLDetailsElement | null>(null)
const busy = ref(false)
const confirmDialog = ref<HTMLDialogElement | null>(null)
const nodeCount = computed(() => flattenTree(active.value.root).length)
const isRootSelected = computed(() => selection.value.some((node) => node.uid === active.value.root.data.uid))
const searchResults = computed(() => query.value.trim() ? flattenTree(active.value.root).filter(({ node }) => node.data.text.toLowerCase().includes(query.value.trim().toLowerCase())) : [])
const searchIndex = ref(0)
const aiTarget = ref<AiExpansionTarget | null>(null)
const aiMap = ref<AiMapContext | null>(null)
const aiChatPanel = ref<InstanceType<typeof AiChatPanel> | null>(null)
const aiPanelOpen = ref(false)
function openAi() {
  aiPanelOpen.value = true
  aiChatPanel.value?.focusInput()
}
function toggleAi() {
  aiPanelOpen.value = !aiPanelOpen.value
  if (aiPanelOpen.value) aiChatPanel.value?.focusInput()
}
function applyAi(target: AiExpansionTarget, topics: string[]) {
  if (!aiTarget.value) throw new Error('请选择目标节点')
  const next = map.applyExpansion(target, topics)
  aiTarget.value = next
  notify(`已插入 ${topics.length} 个子主题`)
  return next
}
function applyAiMap(context: AiMapContext, changes: AiMapChange[]) {
  map.applyMapChanges(context, changes)
  if (selection.value.length === 0) aiMap.value = map.mapContext()
  const count = changes.length
  notify(count ? `已修改导图 ${count} 处` : '没有需要应用的修改')
}
function currentAiTarget() {
  if (!aiTarget.value) throw new Error('请选择目标节点')
  return map.expansionTarget(aiTarget.value)
}
function currentAiMap() {
  return map.mapContext()
}
watch([() => active.value.id, ready, () => selection.value.map((node) => node.uid).join(',')], () => {
  if (!ready.value) { aiTarget.value = null; aiMap.value = null; return }
  if (selection.value.length === 1) {
    aiMap.value = null
    try { aiTarget.value = map.expansionTarget() } catch { aiTarget.value = null }
    return
  }
  aiTarget.value = null
  aiMap.value = selection.value.length === 0 ? map.mapContext() : null
}, { flush: 'post' })
const aiShortcut = useAiShortcut(() => ready.value && selection.value.length <= 1 && !busy.value, openAi)
const { shortcut: aiShortcutValue, loading: aiShortcutLoading, error: aiShortcutError } = aiShortcut

function toggleLeft() {
  leftOpen.value = !leftOpen.value
  if (leftOpen.value && window.innerWidth <= 900) rightOpen.value = false
  resizeCanvas()
}
function toggleRight() {
  rightOpen.value = !rightOpen.value
  if (rightOpen.value && window.innerWidth <= 900) leftOpen.value = false
  resizeCanvas()
}
function resizeCanvas() {
  if (window.innerWidth <= 900) return
  void nextTick(() => {
    map.engine.value?.resize()
    if (ready.value) map.fit()
  })
}
function focusPane(pane: 'primary' | 'secondary') {
  if (pane === 'secondary' && !splitOpen.value) return
  focusedPane.value = pane
}
function selectInPrimary(uid: string) {
  focusPane('primary')
  primaryMap.select(uid)
}
function closeSplit() {
  splitOpen.value = false
  focusedPane.value = 'primary'
  aiTarget.value = null
  aiMap.value = null
  void nextTick(() => {
    primaryMap.engine.value?.resize()
    if (primaryMap.ready.value) primaryMap.fit()
  })
}
function toggleSplit() {
  if (isVsCode) return
  if (splitOpen.value) { closeSplit(); return }
  splitOpen.value = true
  focusedPane.value = 'secondary'
  aiTarget.value = null
  aiMap.value = null
  void nextTick(() => {
    primaryMap.engine.value?.resize()
    secondaryMap.engine.value?.resize()
    // The panes are half as wide now; refit so both start with a usable view.
    if (primaryMap.ready.value) primaryMap.fit()
    secondaryMap.fit()
  })
}
const primaryPaneStyle = computed(() => splitOpen.value ? { flex: `0 0 calc((100% - 6px) * ${splitRatio.value})` } : undefined)
function startSplitResize(event: PointerEvent) {
  if (!splitOpen.value) return
  const stack = (event.currentTarget as HTMLElement).parentElement
  if (!stack) return
  const rect = stack.getBoundingClientRect()
  const vertical = window.matchMedia('(max-width: 900px)').matches
  const move = (moveEvent: PointerEvent) => {
    const ratio = vertical ? (moveEvent.clientY - rect.top) / rect.height : (moveEvent.clientX - rect.left) / rect.width
    splitRatio.value = Math.min(0.8, Math.max(0.2, ratio))
  }
  const finish = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
  event.preventDefault()
}
function paneHandle(element: HTMLElement, target: ReturnType<typeof useMindMap>): SplitPaneHandle {
  return {
    element,
    targetUidAt: (x, y) => target.targetUidAt(x, y),
    hover: (x, y) => target.dropHover(x, y),
    leave: () => target.clearDropHover(),
  }
}
let unregisterSplitPanes: Array<() => void> = []
watch([splitOpen, canvas, secondaryCanvas], () => {
  unregisterSplitPanes.forEach((unregister) => unregister())
  unregisterSplitPanes = []
  if (!splitOpen.value) return
  if (canvas.value) unregisterSplitPanes.push(registerSplitPane(paneHandle(canvas.value, primaryMap)))
  if (secondaryCanvas.value) unregisterSplitPanes.push(registerSplitPane(paneHandle(secondaryCanvas.value, secondaryMap)))
}, { flush: 'post', immediate: true })
// Both engines listen on window; only the pane with focus may run shortcuts.
watch([splitOpen, focusedPane, () => primaryMap.ready.value, () => secondaryMap.ready.value], () => {
  const split = splitOpen.value
  primaryMap.setShortcutsEnabled(!split || focusedPane.value === 'primary')
  secondaryMap.setShortcutsEnabled(split && focusedPane.value === 'secondary')
}, { flush: 'post', immediate: true })
const newDialog = ref<HTMLDialogElement | null>(null)
function createNewDocument() {
  store.add()
  query.value = ''
}
function requestNewDocument() {
  map.capture()
  if (!store.hasUnsavedChanges(active.value.id)) { createNewDocument(); return }
  newDialog.value?.showModal()
}
function discardAndNew() { newDialog.value?.close(); createNewDocument() }
async function saveAndNew() {
  newDialog.value?.close()
  if (await save()) createNewDocument()
}
function selectDocument(id: string) {
  if (id === active.value.id) return
  map.capture()
  store.select(id)
  query.value = ''
}
function duplicateDocument() { map.capture(); store.duplicate(); notify('已创建副本') }
function deleteDocument() { confirmDialog.value?.close(); store.remove(); query.value = '' }
function setLayout(event: Event) {
  active.value.layout = (event.target as HTMLSelectElement).value as Layout
  store.touch()
}
const activeTheme = computed(() => themes.find((item) => item.id === active.value.themeId) ?? themes[0]!)
function setTheme(event: Event) {
  const themeId = (event.target as HTMLSelectElement).value as ThemeId
  if (!themes.some((item) => item.id === themeId)) return
  active.value.themeId = themeId
  store.touch()
}
function setLineStyle(event: Event) {
  const style = lineStyles.find((item) => item.value === (event.target as HTMLSelectElement).value)
  if (style) { active.value.lineStyle = style.value; store.touch() }
}
function style(key: keyof NodeData, value: NodeData[keyof NodeData]) { map.style(key, value) }
async function save(): Promise<boolean> {
  map.capture()
  store.flush()
  if (!isDesktop) {
    if (!storageError.value && !isVsCode) notify('已保存到本机')
    return true
  }
  try {
    if (!(await store.saveToFile())) return false
    notify('已保存到文件')
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : '文件保存失败', true)
    return false
  }
}
async function saveAs() {
  if (!isDesktop || busy.value) return
  map.capture()
  busy.value = true
  try {
    if (await store.saveToFileAs()) notify(`已另存为 ${fileBaseName(active.value.filePath ?? '')}`)
  } catch (error) {
    notify(error instanceof Error ? error.message : '文件保存失败', true)
  } finally { busy.value = false }
}
function focusSearch() {
  leftOpen.value = true
  focusedPane.value = 'primary'
  if (window.innerWidth <= 900) rightOpen.value = false
  void nextTick(() => searchInput.value?.focus())
}
const shortcutDialog = ref<InstanceType<typeof ShortcutSettings> | null>(null)
const commandShortcuts = useCommandShortcuts(map.engine, {
  save, saveAs, search: focusSearch, insert: map.insert, command: map.command, zoomBy: map.zoomBy, fit: map.fit,
}, aiShortcutValue)
function searchNext() {
  if (!searchResults.value.length) return
  const target = searchResults.value[searchIndex.value % searchResults.value.length]
  if (target) primaryMap.select(target.node.data.uid)
  searchIndex.value++
}
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const doc = await readDocumentFile(file)
    map.capture()
    store.importDocument(doc)
    query.value = ''
    if (!isVsCode) notify('导入完成')
  } catch (error) { notify(error instanceof Error ? error.message : '导入失败', true) }
  finally { busy.value = false; input.value = '' }
}
async function chooseImportFile() {
  if (!isDesktop) { importInput.value?.click(); return }
  busy.value = true
  try {
    const picked = await openDesktopImportFile()
    if (!picked) return
    const doc = await readDocumentFile(new File([picked.content], picked.name))
    map.capture()
    store.importDocument(doc)
    query.value = ''
    notify('导入完成')
  } catch (error) { notify(error instanceof Error ? error.message : '导入失败', true) }
  finally { busy.value = false }
}
function findOpenDocument(path: string) {
  return workspace.value.documents.find((doc) => doc.filePath && sameDesktopPath(doc.filePath, path))
}
async function openDocumentAt(path: string, content: string, name: string) {
  const existing = findOpenDocument(path)
  if (existing) {
    selectDocument(existing.id)
    notify(`已切换到 ${name}`)
    return
  }
  const doc = await readDocumentFile(new File([content], name))
  doc.filePath = path
  map.capture()
  store.importDocument(doc)
  query.value = ''
  notify(`已打开 ${name}`)
}
async function openFile() {
  if (!isDesktop) return
  busy.value = true
  try {
    const picked = await openDesktopDocument()
    if (picked) await openDocumentAt(picked.path, picked.content, picked.name)
  } catch (error) { notify(error instanceof Error ? error.message : '打开文件失败', true) }
  finally { busy.value = false }
}
let stopOpenFileListener: (() => void) | undefined
async function drainPendingOpenFiles() {
  const paths = await takePendingOpenFiles()
  for (const path of paths) {
    try { await openDocumentAt(path, await readDesktopTextFile(path), fileBaseName(path)) }
    catch (error) { notify(error instanceof Error ? error.message : `无法打开 ${fileBaseName(path)}`, true) }
  }
}
onMounted(() => {
  if (!isDesktop) return
  void (async () => {
    await drainPendingOpenFiles()
    stopOpenFileListener = await listenOpenFiles(() => { void drainPendingOpenFiles() })
  })()
})
onBeforeUnmount(() => { stopOpenFileListener?.() })
async function exportFile(type: 'json' | 'md' | 'png' | 'svg') {
  if (exportMenu.value) exportMenu.value.open = false
  busy.value = true
  try {
    map.capture()
    const doc = active.value
    let exported: boolean
    if (type === 'json') exported = await downloadText(serializeDocument(doc), `${doc.title}.json`)
    else if (type === 'md') exported = await downloadText(exportMarkdown(doc.root), `${doc.title}.md`, 'text/markdown')
    else exported = await map.exportImage(type)
    if (exported) notify('已导出')
  } catch (error) { notify(error instanceof Error ? error.message : '导出失败', true) }
  finally { busy.value = false }
}
async function addImage(file: File) {
  const node = map.engine.value?.renderer.activeNodeList[0]
  if (!node) return
  try {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('仅支持 PNG、JPEG、WebP 和 GIF 图片')
    if (file.size > 1024 * 1024) throw new Error('图片不能超过 1 MB')
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('图片读取失败'))
      reader.readAsDataURL(file)
    })
    const image = new Image()
    image.src = url
    await image.decode()
    const ratio = Math.min(1, 240 / image.naturalWidth, 160 / image.naturalHeight)
    node.setImage({ url, title: file.name, width: Math.round(image.naturalWidth * ratio), height: Math.round(image.naturalHeight * ratio) })
  } catch (error) { notify(error instanceof Error ? error.message : '图片添加失败', true) }
}
function removeImage() {
  map.engine.value?.renderer.activeNodeList[0]?.setImage({ url: '', title: '', width: 0, height: 0 })
}
async function backupRaw() {
  try { await downloadText(store.rawBackup(), 'xmindmap-local-backup.json') } catch { notify('备份失败', true) }
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && exportMenu.value) exportMenu.value.open = false
}
window.addEventListener('keydown', onKeydown)
function onPageHide() { map.capture(); store.flush() }
window.addEventListener('pagehide', onPageHide)
onBeforeUnmount(() => {
  clearTimeout(messageTimer)
  unregisterSplitPanes.forEach((unregister) => unregister())
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', onPageHide)
})
</script>

<template>
  <div class="workspace">
    <header class="app-header">
      <div class="brand"><span class="brand-mark"><Network :size="23" :stroke-width="1.8" /></span><span>XMindmap<span class="brand-dot">.</span></span></div>
      <div class="header-divider"></div>
      <div class="document-heading">
        <input :value="active.title" class="document-title" aria-label="文档名称" maxlength="100" @change="store.rename(($event.target as HTMLInputElement).value)" @keydown.enter="($event.target as HTMLInputElement).blur()" />
        <span class="save-state" :class="{ failed: storageError }"><span class="status-dot"></span>{{ storageError ? '保存异常' : saved ? '所有更改已保存' : isVsCode ? '未保存' : '正在保存…' }}</span>
      </div>
      <div class="header-actions">
        <IconButton :icon="Keyboard" label="快捷键" @click="shortcutDialog?.show()" />
        <IconButton :icon="uiTheme === 'dark' ? Sun : Moon" :label="uiTheme === 'dark' ? '切换到浅色' : '切换到深色'" @click="toggleUiTheme" />
        <IconButton :icon="Save" label="保存" @click="save" />
        <IconButton v-if="isDesktop" :icon="SaveAll" label="另存为" :disabled="busy" @click="saveAs" />
        <button class="button new-button" :disabled="busy" title="新建导图" @click="requestNewDocument"><FilePlus2 :size="16" /><span>新建</span></button>
        <button v-if="isDesktop" class="button open-button" :disabled="busy" title="打开 .xmm / .smm / .json 文件" @click="openFile"><FolderOpen :size="16" /><span>打开</span></button>
        <button class="button import-button" :disabled="busy" @click="chooseImportFile"><Upload :size="16" /><span>导入</span></button>
        <details ref="exportMenu" class="export-menu">
          <summary class="button primary" :aria-disabled="busy"><Download :size="16" /><span>导出</span><ChevronDown :size="14" /></summary>
          <div class="dropdown">
            <button :disabled="busy" @click="exportFile('json')"><FileText :size="16" />JSON 导图<span>.json</span></button>
            <button :disabled="busy" @click="exportFile('md')"><ListTree :size="16" />Markdown<span>.md</span></button>
            <button :disabled="busy" @click="exportFile('png')"><Download :size="16" />PNG 图片<span>.png</span></button>
            <button :disabled="busy" @click="exportFile('svg')"><Download :size="16" />SVG 矢量图<span>.svg</span></button>
          </div>
        </details>
      </div>
      <input ref="importInput" class="hidden-input" type="file" accept=".json,.smm,.xmm,.mm,.md,.markdown" aria-label="导入文件" @change="importFile" />
    </header>

    <div class="toolbar" aria-label="导图工具栏">
      <div class="toolbar-group">
        <IconButton :icon="leftOpen ? PanelLeftClose : PanelLeftOpen" label="切换左侧栏" :active="leftOpen" @click="toggleLeft" />
        <span class="toolbar-separator"></span>
        <IconButton :icon="Undo2" label="撤销" :disabled="!canUndo" @click="map.command('BACK')" />
        <IconButton :icon="Redo2" label="重做" :disabled="!canRedo" @click="map.command('FORWARD')" />
      </div>
      <span class="toolbar-separator"></span>
      <div class="toolbar-group edit-actions">
        <button class="tool-command" :disabled="!ready" @click="map.insert('child')"><GitBranch :size="17" /><span>子主题</span></button>
        <button class="tool-command" :disabled="!selection.length || isRootSelected" @click="map.insert('sibling')"><Plus :size="17" /><span>同级主题</span></button>
        <IconButton class="insert-parent-button" :icon="ArrowUpFromLine" label="插入父主题" :disabled="!selection.length || isRootSelected" @click="map.insert('parent')" />
        <IconButton :icon="Trash2" label="删除节点" :disabled="!selection.length || isRootSelected" @click="map.command('REMOVE_NODE')" />
        <NodeIconPicker :nodes="selection" @choose="map.setIcon" @clear="map.clearIcons" />
        <IconButton :icon="Sparkles" label="AI 对话" :title="`${aiPanelOpen ? '隐藏' : '显示'} AI 对话 (${shortcutLabel(aiShortcutValue, aiShortcut.mac)})`" :active="aiPanelOpen" :disabled="!ready" @click="toggleAi" />
      </div>
      <span class="toolbar-separator desktop-tool"></span>
      <div class="toolbar-group desktop-tool">
        <IconButton :icon="ArrowUpFromLine" label="上移节点" :disabled="!selection.length || isRootSelected" @click="map.command('UP_NODE')" />
        <IconButton :icon="ArrowDownToLine" label="下移节点" :disabled="!selection.length || isRootSelected" @click="map.command('DOWN_NODE')" />
      </div>
      <div class="toolbar-spacer"></div>
      <div class="toolbar-group toolbar-design">
        <label class="layout-select">
          <span class="theme-mark" :style="{ backgroundColor: activeTheme.colors[0] }"></span>
          <select aria-label="导图主题" :value="active.themeId" @change="setTheme">
            <option v-for="theme in themes" :key="theme.id" :value="theme.id">{{ theme.label }}</option>
          </select>
        </label>
        <span class="toolbar-separator"></span>
        <label class="layout-select">
          <select aria-label="连线样式" :disabled="!supportsLineStyle(active.layout)" :value="supportsLineStyle(active.layout) ? active.lineStyle : 'fixed'" @change="setLineStyle">
            <option v-if="!supportsLineStyle(active.layout)" value="fixed">布局固定</option>
            <option v-for="style in lineStyles" :key="style.value" :value="style.value">{{ style.label }}</option>
          </select>
        </label>
        <span class="toolbar-separator"></span>
        <label class="layout-select"><Network :size="16" /><select aria-label="导图布局" :value="active.layout" @change="setLayout"><option v-for="layout in layouts" :key="layout.value" :value="layout.value">{{ layout.label }}</option></select></label>
      </div>
      <span class="toolbar-separator"></span>
      <IconButton :icon="Columns2" label="分屏" :title="splitOpen ? '关闭分屏' : '分屏编辑当前文档，可在两屏间拖动节点'" :active="splitOpen" :disabled="isVsCode" @click="toggleSplit" />
      <IconButton :icon="rightOpen ? PanelRightClose : PanelRightOpen" label="切换属性面板" :active="rightOpen" @click="toggleRight" />
    </div>

    <div v-if="storageError" class="storage-warning" role="alert"><span>{{ storageError }}</span><button @click="backupRaw">备份原始数据</button></div>

    <main v-if="loaded" class="editor-body">
      <aside v-if="leftOpen" class="left-panel">
        <div class="panel-heading"><span><FolderOpen :size="16" />{{ isVsCode ? '当前文件' : '我的导图' }}</span><IconButton :icon="FilePlus2" label="新建导图" @click="requestNewDocument" /></div>
        <div v-if="!isVsCode" class="document-list" aria-label="本地文档">
          <button v-for="doc in workspace.documents" :key="doc.id" class="document-item" :class="{ selected: doc.id === active.id }" :title="doc.filePath ?? doc.title" @click="selectDocument(doc.id)"><FileText :size="16" /><span>{{ doc.title }}</span><span v-if="doc.id === active.id" class="document-active-dot"></span></button>
        </div>
        <div class="document-tools"><span>{{ isVsCode ? 'VS Code' : `${workspace.documents.length} 个本地文档` }}</span><IconButton :icon="Copy" label="复制当前导图" @click="duplicateDocument" /><IconButton v-if="!isVsCode" :icon="Trash2" label="删除当前导图" @click="confirmDialog?.showModal()" /></div>
        <div class="outline-heading"><span><ListTree :size="16" />大纲</span><div><IconButton :icon="Plus" label="展开全部" @click="primaryMap.command('EXPAND_ALL')" /><IconButton :icon="Minus" label="收起全部" @click="primaryMap.command('UNEXPAND_ALL')" /></div></div>
        <form class="search-box" @submit.prevent="searchNext"><Search :size="15" /><input ref="searchInput" v-model="query" aria-label="搜索节点" placeholder="搜索节点" @input="searchIndex = 0" /><button v-if="query" type="button" aria-label="清除搜索" @click="query = ''"><X :size="14" /></button></form>
        <div v-if="query" class="search-summary"><span>{{ searchResults.length }} 个匹配结果</span><button :disabled="!searchResults.length" @click="searchNext">下一个<ChevronRight :size="13" /></button></div>
        <OutlineTree :root="active.root" :selected-uid="primarySelectedUid" :query="query" @select="selectInPrimary" @toggle="primaryMap.toggle" @rename="primaryMap.editText" @remove="primaryMap.remove" />
        <div class="local-note"><span class="status-dot"></span>{{ isVsCode ? '文件工作空间' : '本地工作空间' }}<span>{{ isVsCode ? 'VSCODE' : 'LOCAL' }}</span></div>
      </aside>

      <div class="pane-stack" :class="{ split: splitOpen }">
        <section class="canvas-area pane primary-pane" :class="{ focused: splitOpen && focusedPane === 'primary' }" :style="primaryPaneStyle" aria-label="思维导图编辑区" @pointerdown.capture="focusPane('primary')">
          <div class="canvas-caption"><span class="canvas-caption-dot"></span>{{ layouts.find((layout) => layout.value === active.layout)?.label }}<span class="caption-divider">/</span><span>{{ nodeCount }} 个节点</span></div>
          <div ref="canvas" class="map-canvas" data-testid="mind-map-canvas"></div>
          <div v-if="!primaryReady" class="canvas-loading"><LoaderCircle :size="22" class="spin" />正在打开导图</div>
          <div class="canvas-controls">
            <IconButton :icon="Minus" label="缩小" :disabled="primaryZoom <= 20" @click="primaryMap.zoomBy(-1)" />
            <button class="zoom-value" title="重置缩放" aria-label="重置缩放" @click="primaryMap.resetZoom">{{ primaryZoom }}%</button>
            <IconButton :icon="Plus" label="放大" :disabled="primaryZoom >= 300" @click="primaryMap.zoomBy(1)" />
            <span class="toolbar-separator"></span>
            <IconButton :icon="Maximize" label="适应画布" @click="primaryMap.fit" />
          </div>
        </section>

        <button v-if="splitOpen" class="split-divider" type="button" aria-label="调整分屏比例" title="拖动调整分屏比例" @pointerdown="startSplitResize"></button>

        <section v-if="splitOpen" class="canvas-area pane secondary-pane" :class="{ focused: focusedPane === 'secondary' }" :style="{ flex: '1 1 0' }" aria-label="第二个思维导图编辑区" @pointerdown.capture="focusPane('secondary')">
          <div class="canvas-caption secondary-caption">
            <span class="canvas-caption-dot"></span>
            <span class="secondary-title">{{ active.title }}</span>
            <span class="caption-divider">/</span>
            <span class="secondary-count">同一文档 · {{ nodeCount }} 个节点</span>
            <button class="pane-close" type="button" aria-label="关闭分屏" title="关闭分屏" @click="closeSplit"><X :size="13" /></button>
          </div>
          <div ref="secondaryCanvas" class="map-canvas" data-testid="mind-map-canvas-secondary"></div>
          <div v-if="!secondaryReady" class="canvas-loading"><LoaderCircle :size="22" class="spin" />正在打开导图</div>
          <div class="canvas-controls">
            <IconButton :icon="Minus" label="缩小第二屏" :disabled="secondaryZoom <= 20" @click="secondaryMap.zoomBy(-1)" />
            <button class="zoom-value" title="重置第二屏缩放" aria-label="重置第二屏缩放" @click="secondaryMap.resetZoom">{{ secondaryZoom }}%</button>
            <IconButton :icon="Plus" label="放大第二屏" :disabled="secondaryZoom >= 300" @click="secondaryMap.zoomBy(1)" />
            <span class="toolbar-separator"></span>
            <IconButton :icon="Maximize" label="适应第二屏" @click="secondaryMap.fit" />
          </div>
        </section>

        <AiChatPanel v-show="aiPanelOpen" ref="aiChatPanel" :visible="aiPanelOpen" :target="aiTarget" :map="aiMap" :current-target="currentAiTarget" :current-map="currentAiMap" :apply="applyAi" :apply-map="applyAiMap" :shortcut="aiShortcutValue" :shortcut-loading="aiShortcutLoading" :shortcut-error="aiShortcutError" :mac="aiShortcut.mac" :save-shortcut="aiShortcut.save" />
      </div>

      <aside v-if="rightOpen" class="right-panel">
        <div class="panel-heading"><span><Settings2 :size="16" />节点</span></div>
        <div class="inspector-content">
          <NodeInspector :nodes="selection" :theme="activeTheme" @style="style" @style-template="map.applyStyles" @properties="map.properties" @image="addImage" @remove-image="removeImage" @preview="openNodeLink" />
        </div>
        <div class="panel-bottom"><span class="status-dot"></span>{{ selection.length ? `已选择 ${selection.length} 个节点` : '未选择节点' }}</div>
      </aside>
    </main>

    <div v-else class="empty-state">{{ storageError || '正在读取 VS Code 文件…' }}</div>
    <footer class="status-bar"><span :title="active.filePath ?? ''"><span class="status-dot"></span>{{ isVsCode ? 'VS Code 文件' : active.filePath ? `文件 · ${fileBaseName(active.filePath)}` : isDesktop ? '本地存储（未关联文件）' : '本地存储' }}</span><span>{{ active.title }}</span><span class="status-spacer"></span><span>{{ nodeCount }} 个节点</span><span class="footer-brand">XMindmap</span></footer>
    <div v-if="message" class="toast" :class="{ error: isError }" :role="isError ? 'alert' : 'status'"><component :is="isError ? X : Check" :size="17" />{{ message }}<button aria-label="关闭提示" @click="message = ''"><X :size="14" /></button></div>
    <div v-if="busy" class="busy-indicator" role="status"><LoaderCircle :size="16" class="spin" />正在处理文件…</div>

    <MarkdownPreview ref="markdownPreview" />
    <ShortcutSettings ref="shortcutDialog" :shortcuts="commandShortcuts.shortcuts.value" :mac="aiShortcut.mac" :loading="commandShortcuts.loading.value" :load-error="commandShortcuts.error.value" :save="commandShortcuts.update" :reset="commandShortcuts.reset" />
    <dialog ref="newDialog" class="confirm-dialog" @click="($event.target === newDialog) && newDialog?.close()">
      <form method="dialog">
        <div class="dialog-heading"><h2>保存当前改动？</h2><IconButton :icon="X" label="取消新建" @click="newDialog?.close()" /></div>
        <p>“{{ active.title }}”有尚未保存到文件的改动，新建导图前是否先保存？</p>
        <div class="dialog-actions"><button class="button" value="cancel">取消</button><button type="button" class="button" @click="discardAndNew">不保存</button><button type="button" class="button primary" @click="saveAndNew">保存并新建</button></div>
      </form>
    </dialog>
    <dialog ref="confirmDialog" class="confirm-dialog" @click="($event.target === confirmDialog) && confirmDialog?.close()">
      <form method="dialog"><div class="dialog-heading"><h2>删除导图？</h2><IconButton :icon="X" label="取消删除" @click="confirmDialog?.close()" /></div><p>“{{ active.title }}” 将从本机移除，此操作无法撤销。</p><div class="dialog-actions"><button class="button" value="cancel">取消</button><button type="button" class="button danger" @click="deleteDocument">确认删除</button></div></form>
    </dialog>
  </div>
</template>
