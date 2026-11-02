import type { MapTheme } from './themes'
import type { NodeData, NodeShape } from './types'

/** Node properties a style template is allowed to touch. */
export const nodeStyleKeys = [
  'fillColor', 'color', 'borderColor', 'borderWidth', 'borderRadius',
  'fontSize', 'fontWeight', 'fontStyle', 'shape', 'lineColor',
] as const

export type NodeStyleKey = (typeof nodeStyleKeys)[number]
export type NodeStyleValues = Partial<Pick<NodeData, NodeStyleKey>>

/**
 * Selection data enriched with the styles stored on the node itself. An empty
 * `styleOverrides` means every visual property falls back to the document theme.
 */
export interface SelectedNodeData extends NodeData {
  styleOverrides?: NodeStyleValues
}

interface TemplatePreview {
  fillColor: string
  color: string
  borderColor: string
  borderWidth: number
  borderRadius: number
  fontSize?: number
  fontWeight: string
  fontStyle: string
  shape: NodeShape
}

export type TemplateGroup = 'heading' | 'style'

export interface NodeStyleTemplate {
  id: string
  label: string
  group: TemplateGroup
  /** Applied as a whole; `undefined` clears a property back to the document theme. */
  style: NodeStyleValues
  preview: TemplatePreview
  /** Drops every node-level override so the node follows its theme layer again. */
  reset?: boolean
}

function preview(fillColor: string, color: string, borderColor: string, borderWidth: number, borderRadius: number, shape: NodeShape, fontSize?: number, fontWeight = 'normal', fontStyle = 'normal'): TemplatePreview {
  return { fillColor, color, borderColor, borderWidth, borderRadius, fontSize, fontWeight, fontStyle, shape }
}

function resetStyle(): NodeStyleValues {
  return Object.fromEntries(nodeStyleKeys.map((key) => [key, undefined])) as NodeStyleValues
}

/**
 * Built-in node templates, shown in two groups: a heading ladder with
 * descending font sizes for structuring levels, and quick visual styles.
 * Theme-derived entries take their palette from the active document theme so
 * they always match the map; semantic ones carry a fixed palette with
 * text/fill pairs chosen for contrast.
 */
export function nodeStyleTemplates(theme: MapTheme): NodeStyleTemplate[] {
  const [accent, light, line] = theme.colors
  const heading = (id: string, label: string, fontSize: number, style: NodeStyleValues, p: TemplatePreview): NodeStyleTemplate => ({ id, label, group: 'heading', style, preview: p })
  return [
    // 标题层级：字号递减，用来快速区分中心主题 / 分支 / 叶子。
    heading('h1', '一级标题', 20, {
      fillColor: accent, color: '#ffffff', borderColor: accent, borderWidth: 0, borderRadius: 8,
      fontSize: 20, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle',
    }, preview(accent, '#ffffff', accent, 0, 8, 'roundedRectangle', 20, 'bold')),
    heading('h2', '二级标题', 16, {
      fillColor: light, color: accent, borderColor: line, borderWidth: 1, borderRadius: 6,
      fontSize: 16, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle',
    }, preview(light, accent, line, 1, 6, 'roundedRectangle', 16, 'bold')),
    heading('h3', '三级标题', 14, {
      fillColor: '#ffffff', color: accent, borderColor: line, borderWidth: 1, borderRadius: 5,
      fontSize: 14, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle',
    }, preview('#ffffff', accent, line, 1, 5, 'roundedRectangle', 14, 'bold')),
    heading('body', '正文', 13, {
      fillColor: undefined, color: undefined, borderColor: undefined, borderWidth: 1, borderRadius: 5,
      fontSize: 13, fontWeight: 'normal', fontStyle: 'normal', shape: 'roundedRectangle',
    }, preview('#f7f8fa', '#40434b', '#d9dde3', 1, 5, 'roundedRectangle', 13)),
    // 快速样式：语义与视觉变化。
    { id: 'accent', label: '强调', group: 'style',
      style: { fillColor: accent, color: '#ffffff', borderColor: accent, borderWidth: 0, borderRadius: 6, fontSize: undefined, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview(accent, '#ffffff', accent, 0, 6, 'roundedRectangle', undefined, 'bold') },
    { id: 'soft', label: '浅底', group: 'style',
      style: { fillColor: light, color: accent, borderColor: line, borderWidth: 1, borderRadius: 6, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview(light, accent, line, 1, 6, 'roundedRectangle') },
    { id: 'outline', label: '轮廓', group: 'style',
      style: { fillColor: '#ffffff', color: accent, borderColor: accent, borderWidth: 2, borderRadius: 6, fontSize: undefined, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview('#ffffff', accent, accent, 2, 6, 'roundedRectangle', undefined, 'bold') },
    { id: 'pill', label: '胶囊', group: 'style',
      style: { fillColor: light, color: accent, borderColor: line, borderWidth: 1, borderRadius: 999, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'ellipse' },
      preview: preview(light, accent, line, 1, 999, 'ellipse') },
    { id: 'note', label: '便签', group: 'style',
      style: { fillColor: '#fff6c8', color: '#5f4c0a', borderColor: '#e8d795', borderWidth: 1, borderRadius: 4, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'rectangle' },
      preview: preview('#fff6c8', '#5f4c0a', '#e8d795', 1, 4, 'rectangle') },
    { id: 'alert', label: '警示', group: 'style',
      style: { fillColor: '#fdecea', color: '#a02c26', borderColor: '#efb4ae', borderWidth: 1, borderRadius: 6, fontSize: undefined, fontWeight: 'bold', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview('#fdecea', '#a02c26', '#efb4ae', 1, 6, 'roundedRectangle', undefined, 'bold') },
    { id: 'success', label: '完成', group: 'style',
      style: { fillColor: '#e4f5ec', color: '#1d7a53', borderColor: '#b2e0c8', borderWidth: 1, borderRadius: 6, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview('#e4f5ec', '#1d7a53', '#b2e0c8', 1, 6, 'roundedRectangle') },
    { id: 'info', label: '信息', group: 'style',
      style: { fillColor: '#e8f1fd', color: '#1d5dc0', borderColor: '#bcd6f5', borderWidth: 1, borderRadius: 6, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview('#e8f1fd', '#1d5dc0', '#bcd6f5', 1, 6, 'roundedRectangle') },
    { id: 'night', label: '夜幕', group: 'style',
      style: { fillColor: '#2c3444', color: '#eef1f7', borderColor: '#2c3444', borderWidth: 0, borderRadius: 6, fontSize: undefined, fontWeight: 'normal', fontStyle: 'normal', shape: 'roundedRectangle' },
      preview: preview('#2c3444', '#eef1f7', '#2c3444', 0, 6, 'roundedRectangle') },
    { id: 'theme', label: '跟随主题', group: 'style', reset: true,
      style: resetStyle(),
      preview: preview(light, accent, line, 1, 6, 'roundedRectangle') },
  ]
}
