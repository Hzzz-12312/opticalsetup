// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import { getLocale, onLocaleChange } from '../i18n.js';
import { messages as components } from './workbench-zh.js';
import { messages as controls } from './controls-zh.js';
import { messages as inspector } from './inspector-zh.js';

const messages = new Map(Object.entries({ ...components, ...controls, ...inspector }));
const patterns = [
  [/^R = (.+) mm; opening = (.+) mm$/, '曲率半径 $1 mm；孔径 $2 mm'],
  [/^(.+) mm · radius (.+) mm$/, '$1 mm · 半径 $2 mm'],
  [/^(.+) · (.+) ppm of f$/, '$1 · 焦距的 $2 ppm'],
  [/^(.+) mm pupil · no beam$/, '瞳孔直径 $1 mm，尚无光束'],
  [/^(.+) rated · no beam$/, '标称 $1，尚无光束'],
  [/^(.+) nm peak · (.+) waves at (.+) nm$/, '峰值 $1 nm，在 $3 nm 处相当于 $2 个波长'],
  [/^(.+) at (.+) nm if the beam fills the aperture$/, '当光束填满孔径时，在 $2 nm 处为 $1'],
  [/^Fixed at (.+) nm$/, '固定于 $1 nm'],
  [/^(.+) lines · (.+) nm$/, '$1 条谱线，$2 nm'],
  [/^(.+) µs — up to (.+) kHz$/, '$1 µs，最高 $2 kHz'],
  [/^(.+) µm · (.+) waves at (.+) nm$/, '$1 µm，在 $3 nm 处相当于 $2 个波长'],
  [/^Sweeping the signal (.+) nm and back every (.+) s$/, '信号光在 $1 nm 间往返扫描，周期 $2 秒'],
  [/^Stepping through (.+) nm, (.+) s each$/, '依次切换至 $1 nm，每个波长停留 $2 秒'],
  [/^Tuned to (.+) nm · gain band (.+) nm FWHM · peak small-signal gain (.+) dB No light has reached the input ports yet$/, '调谐至 $1 nm，增益半高全宽 $2 nm，峰值小信号增益 $3 dB。输入端口尚无入射光。'],
  [/^(Cemented doublet|Air-spaced doublet|Singlet) · (\d+) surfaces$/, (_, lens, n) => ({'Cemented doublet':'胶合双透镜','Air-spaced doublet':'空气间隔双透镜',Singlet:'单透镜'}[lens] + '，' + n + ' 个表面')],
  [/^(.+) Autosave is paused to protect the saved data\..*$/, (_, reason) => chinese(reason) + ' 为保护原数据，自动保存已暂停。你可以继续编辑，并点击「保存」下载当前光路。'],
  [/^Unsupported sketch version: (.+)$/, '不支持此光路版本：$1'],
  [/^(Setup name|Description|Reference) is required$/, (_, name) => '请填写' + chinese(name)],
  [/^(Setup name|Description|Reference) is too long$/, (_, name) => chinese(name) + '超过长度限制'],
  [/^Move surface (\d+) up$/, '上移第 $1 面'],
  [/^Move surface (\d+) down$/, '下移第 $1 面'],
  [/^Remove surface (\d+)$/, '删除第 $1 面'],
  [/^(\d+) anchors? · click or press-drag to continue$/, '已有 $1 个锚点，单击或按住拖动以继续'],
  [/^(.+) already exists$/, (_, name) => '已存在' + chinese(name)],
  [/^This is OpticalSetup (.+?), kept so that setups shared from it keep opening as they were made. The current version is (.+)\.$/, '这是保留的 OpticalSetup $1 版本，可按原样打开该版本分享的光路。当前版本为 $2。'],
  [/^Detector screen connected to (.+)$/, (_, name) => '探测器显示屏已连接至' + chinese(name)],
  [/^Time scale automatically adjusted to (.+?) to show the animation(?: of (.+?))?\.$/, (_, scale, driver) => '时间倍率已自动调至 ' + chinese(scale) + '，以显示' + (driver ? chinese(driver) : '') + '动画。'],
  [/^Displaying (.+)$/, (_, name) => '当前显示：' + chinese(name)],
  [/^(.+): no signal$/, (_, name) => chinese(name) + '：无信号'],
  [/^Linear (.+°)$/, '线偏振 $1'],
  [/^Partly linear (.+°)$/, '部分线偏振 $1'],
  [/^Coherent · (\d+) paths$/, '相干叠加，$1 条光路'],
  [/^(\d+) sources? · (.*)$/, '$1 个光源 · $2'],
  [/^(\d+) source trains · mixed settings$/, '$1 个源脉冲序列，设置不同'],
  [/^(.+) arrival window · widths enlarged when sub-pixel$/, '到达时间窗 $1；小于一个像素的脉宽放大显示'],
  [/^(.+) nm, (.+) nm wide( \(illustrative\))?$/, (_, a, b, note) => a + ' nm，带宽 ' + b + ' nm' + (note ? '（示意）' : '')],
  [/^(.+) nm: (.+) mm into the active layer · zR (.+?) µm$/, '$1 nm：进入活性层 $2 mm，瑞利长度 $3 µm'],
  [/^(.+) nm: arriving together, (.+)% temporal overlap$/, '$1 nm：同时到达，时间重叠率 $2%'],
  [/^(.+) \(numerical, from the computed field\)$/, '$1（由计算场数值求得）'],
  [/^(.+) · assuming (.+)$/, (_, duration, shape) => duration + '，假设为' + chinese(shape)],
  [/^(.+) \(model knowledge, not measured\) — the assumption reads (.+)% (long|short); this pulse's own ratio is (.+)$/, (_, duration, difference, direction, ratio) => duration + '（模型值）；假设脉形使读数偏' + (direction === 'long' ? '长' : '短') + ' ' + difference + '%。此脉冲的解卷积因子为 ' + ratio],
  [/^(.+) \((.+)× · compressed\)$/, '$1（压缩至 $2 倍）'],
  [/^Parallel and overlapping across (.+)$/, '在 $1 波段平行且重叠'],
  [/^Absorbs around (.+?) nm(?: \((.+?) photons of (.+?) nm\))?, emits a (.+?) nm band at (.+?) nm\.$/, (_, absorption, photons, wavelength, width, emission) => '吸收波长约 ' + absorption + ' nm' + (photons ? '（' + wavelength + ' nm 的 ' + photons + ' 光子激发）' : '') + '，发射中心 ' + emission + ' nm，带宽 ' + width + ' nm。'],
  [/^Pump (.+?) nm, (.+?) nm FWHM, (.+?) here; Stokes (.+?) nm, (.+?) nm FWHM, (.+?) here → (.+?) cm⁻¹ probed, (.+?) cm⁻¹ resolution \((.+?)\)$/, (_, pump, pw, pt, stokes, sw, st, shift, resolution, model) => '泵浦光 ' + pump + ' nm，半高全宽 ' + pw + ' nm，此处脉宽 ' + pt + '；斯托克斯光 ' + stokes + ' nm，半高全宽 ' + sw + ' nm，此处脉宽 ' + st + '。探测拉曼位移 ' + shift + ' cm⁻¹，分辨率 ' + resolution + ' cm⁻¹（' + chinese(model === 'transform-limited pulses' ? 'Transform-limited pulses' : model) + '）。'],
  [/^(.+) exact value$/, (_, name) => chinese(name) + '精确值'],
  [/^Version (.+)\.$/, '版本 $1'],
  [/^Surface (\d+)$/, '表面 $1'],
  [/^Line (\d+)$/, '谱线 $1'],
  [/^(\d+) \/ (\d+) rows$/, '$1 / $2 行'],
  [/^Null F–C colour with R(\d+)$/, '调整 R$1 消除 F–C 色差'],
  [/^(.+) \(half contrast\)$/, '$1（半对比度）'],
  [/^(\d+) components$/, (_, n) => n + ' 个元件'],
  [/^(\d+) of (\d+)$/, (_, n, total) => n + ' / ' + total],
  [/^(\d+) settings?$/, (_, n) => n + ' 项设置'],
  [/^(\d+) objects selected$/, (_, n) => '已选中 ' + n + ' 个对象'],
  [/^(\d+%) · ([\d.]+) mm grid$/, '$1 · $2 mm 网格'],
  [/^Zoom (\d+%) — ([\d.]+) mm grid\..*$/, '缩放 $1，网格间距 $2 mm。滚轮或双指滑动平移，捏合或 Ctrl/⌘ 加滚轮缩放。也可拖动空白处、按中键拖动或按住空格拖动。'],
  [/^Snap to ([\d.]+) mm .+ grid; Option bypasses snapping$/, '吸附到 $1 mm 网格；按住 Alt/Option 暂时取消吸附'],
  [/^Rendering frames (\d+%)…$/, '正在渲染帧 $1…'],
  [/^Open the (.+) calculator →$/, (_, name) => '打开' + chinese(name) + '计算器 →'],
  [/^Place (.+)$/, (_, name) => '放置' + chinese(name)],
  [/^Adding (.+)$/, (_, name) => '正在添加' + chinese(name)],
  [/^purple knob tunes (.+)$/i, (_, name) => '拖动紫色旋钮可调节' + chinese(name)],
  [/^Load example “(.+)”\? This replaces the current sketch \(Undo brings it back\)\.$/, (_, name) => '加载示例“' + chinese(name) + '”？当前光路将被替换，可通过撤销恢复。'],
  [/^Open “(.+)”\? This replaces the current sketch \(Undo brings it back\)\.$/, '打开“$1”？当前光路将被替换，可通过撤销恢复。'],
  [/^Load “(.+)” from the community\? This replaces the current sketch \(Undo brings it back\)\.$/, '加载社区光路“$1”？当前光路将被替换，可通过撤销恢复。'],
  [/^Opening this setup will replace the (\d+) items? on your canvas\..*Open it\?$/, '打开后将替换画布上的 $1 个元件，可撤销恢复。继续打开？'],
  [/^Could not (load example|load this community setup|open file|create share link|open shared sketch): (.+)$/, (_, action, detail) => ({'load example':'示例加载失败','load this community setup':'社区光路加载失败','open file':'文件打开失败','create share link':'分享链接创建失败','open shared sketch':'分享光路打开失败'}[action] + '：' + chinese(detail))],
  [/^Saved to (.+)$/, '已保存到 $1'],
  [/^Could not save: (.+)$/, (_, detail) => '保存失败：' + chinese(detail)],
  [/^Downloaded (.+)\.$/, '已下载 $1。'],
  [/^The browser did not allow writing this file\.$/, '浏览器没有允许写入这个文件'],
  [/^The local file service is not answering\..*$/, '本地文件服务没有响应，请关闭启动器窗口后重新双击「启动光学工作台.cmd」。'],
];

function chinese(key) {
  if (messages.has(key)) return messages.get(key);
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(key)) return key.replace(pattern, replacement);
  }
  if (key.includes(' · ')) {
    const parts = key.split(' · ');
    if (parts.some(part => messages.has(part))) return parts.map(chinese).join(' · ');
  }
  return key;
}

export function localize(value, locale = getLocale()) {
  if (locale !== 'zh' || typeof value !== 'string') return value;
  const key = value.trim().replace(/\s+/g, ' ');
  const result = chinese(key);
  return result === key ? value : value.replace(value.trim(), () => result);
}

// Translate only instrument engravings from the renderer. User annotations,
// linked sensor names and plotted data are left as drawn.
const engravings = new Map([
  ['cwlaser', ['CW LASER']], ['pulsedlaser', ['LASER']], ['sclaser', ['SC LASER']],
  ['camera', ['no beam', 'COHERENT CANCELLATION']],
  ['display', ['STANDBY', 'NO SIGNAL', 'COHERENT CANCELLATION', 'QUAL', 'nm · DETECTED λ', 'Σw 0.00 · aim at sensor face']],
  ['figureframe', ['FIGURE']],
]);

// The starter instruction is part of a stock sketch and also appears in old
// autosaves. Render a translated copy while keeping its editable source intact.
export const STARTER_HINT = 'Choose a source and add\ncomponents from the library.';
export function canvasElementView(element) {
  if (element.type !== 'textlabel' || element.params.text !== STARTER_HINT || getLocale() !== 'zh') return element;
  return { ...element, params: { ...element.params, text: localize(STARTER_HINT) } };
}

export function localizeInstrument(svg, type) {
  if (getLocale() !== 'zh') return svg;
  for (const label of engravings.get(type) || []) {
    svg = svg.replaceAll('>' + label + '</text>', '>' + chinese(label) + '</text>');
  }
  return svg;
}

// Keep the source per slot. Live readouts can overwrite the same node with a
// new English value; switching back must restore the latest reading.
export function bindWorkbenchCopy(doc) {
  const originals = new WeakMap();
  const attributes = ['title', 'aria-label', 'placeholder', 'label'];
  const skipped = 'svg, script, style, [contenteditable], .brand, [data-lang-target]';
  function update(node, property) {
    const value = property ? node.getAttribute(property) : node.data;
    if (!value) return;
    const saved = originals.get(node)?.get(property);
    const source = saved?.shown === value ? saved.source : value;
    const shown = localize(source);
    if (shown === value) return;
    if (!originals.has(node)) originals.set(node, new Map());
    originals.get(node).set(property, { source, shown });
    if (property) node.setAttribute(property, shown);
    else node.data = shown;
  }
  function visit(node) {
    if (node.nodeType === 3) { update(node, null); return; }
    if (node.nodeType !== 1) return;
    if (node.localName === 'svg') {
      const labels = engravings.get(node.closest('.palitem')?.dataset.type);
      if (labels) for (const caption of node.querySelectorAll('text')) {
        const child = caption.firstChild;
        if (child?.nodeType === 3 && (labels.includes(child.data) || originals.has(child))) update(child, null);
      }
      return;
    }
    if (node.matches(skipped)) return;
    for (const name of attributes) if (node.hasAttribute(name)) update(node, name);
    if (node.tagName !== 'TEXTAREA') {
      for (const child of node.childNodes) visit(child);
    }
  }
  // Observe interface regions individually. Animated SVG figures are redrawn
  // every frame and may contain the scientist's own labels.
  const regions = [...doc.body.children].filter(node => !node.matches('main, script'));
  regions.push(...doc.querySelectorAll('#palette, #inspector, #canvasWrap > :not(svg)'));
  const refresh = () => {
    for (const region of regions) visit(region);
    doc.title = localize('OpticalSetup — 2D optical setup builder');
    const search = doc.getElementById('paletteSearch');
    if (search?.value) search.dispatchEvent(new Event('input'));
  };
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type !== 'attributes' && record.target.parentElement?.closest('textarea')) continue;
      if (record.target.parentElement?.closest(skipped) || record.target.closest?.(skipped)) continue;
      if (record.type === 'childList') {
        for (const child of record.addedNodes) visit(child);
      } else if (record.type === 'attributes') update(record.target, record.attributeName);
      else update(record.target, null);
    }
  });
  for (const region of regions) observer.observe(region, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes,
  });
  onLocaleChange(refresh);
  refresh();
}
