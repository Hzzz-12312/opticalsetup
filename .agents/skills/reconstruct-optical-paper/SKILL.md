---
name: reconstruct-optical-paper
description: 根据光学仪器论文的正文、图注和光路图评估是否值得绘制。用户确认图号或范围后，生成 OpticalSetup 可编辑场景 JSON 及与论文、图号、器件和参数关联的来源记录。场景必须用已注册器件和追迹光线构成，不得用手绘光束或 box 代替光源、样品和传播。适用于文献光路重建、拉曼光路筛选和光路数据库建库。
---

# 文献光路评估与重建

工作台是"计算型"画布：光由光源发出，器件表面决定反射、折射和分光，探测器给出读数。**画得像不等于算得对**——本 skill 的成品标准是场景能运行、有读数，而不是截图好看。

## 0. 不可协商的规则

每次生成场景前先接受这五条。任何一条不满足，先修场景，不要用示意图绕过。

1. **光必须被追迹。** `beams` 只允许两类：
   - `kind: "fiber"` 的光纤（承载光时 `propagate: true`）；
   - `kind: "beam"` 且 `dash: true` 的注释线，或只有 2 个点的方向箭头（`arrow: true`）。

   **禁止**用 `kind:"beam"` 的长实线（`dash:false`）画主光路，**禁止**用箭头代替光源。
2. **器件必须来自注册表。** 先运行 `scripts/catalog.mjs` 查当前类型；不得发明 `type`，不得用 `box`、`polygon`、`freeglass` 冒充光学器件或样品。
3. **样品必须是 Specimens 类。** 只有 `sample`、`stage`、`phaseplate` 会产生或调制信号；`box` 是自定义挡光块，不能标成"样品"。
4. **每条光路都要有源头和去处。** 至少一个 Sources 元件；测量场景至少一个 Detectors 元件；交付时附探测器读数，读数全黑视为未完成。
5. **算不出来的部分写进记录，不画上画布。** 用 `source.json` 的 `limitations` 说明缺什么、为什么，不用线条补物理。

## 第一轮：只评估

读取用户给的论文，核对题名、作者、年份和 DOI。实际查看候选光路图页面（含箭头、颜色、图例及子图边界），结合图注、方法与补充材料交叉核对。不要仅凭摘要推断光路。遇到低分辨率或缺页，指出具体缺失和它影响的判定；能独立评估的其他图照常评估。

用中文先给结论，再按候选图提供：图号和 PDF 页码、光路类型与用途、光源至样品和样品至探测端的路径、对数据库的价值、能还原的部分及缺口。判为「建议绘制整套」「建议只绘制某个模块」或「建议暂缓」，说明理由。区分实物照片、原理框图及实际实验布局。对商用黑箱，仅还原论文披露的外部接口；可以单列值得重建的探头等子系统。

结束本轮并等用户明确选择。即使高度推荐，也不提前生成场景或分配永久编号。用户跳过即结束；若只要求一张子图，后续只处理该范围。

## 第二轮：重建并登记

### 1. 查重、编号、归档

在用户指定的光路库或项目已有数据目录检索已有来源记录。首次没有光路库时在项目下使用「文献光路库」。按规范化 DOI 去重；无 DOI 时比对题名、作者和年份。复用已有 P 编号，否则分配未使用的下一个 P0001 式编号，创建前复核冲突。将原 PDF 复制到编号目录（如 P0001/P0001.pdf），保留原件。若只能引用已上传文件，保留原文件名及可持久定位的文件标识，并说明未复制。

### 2. 查器件库并选型

下面的 `<skill-dir>` 是加载本 skill 时给出的 Base directory（在本仓库内是 `.agents/skills/reconstruct-optical-paper`）。两个脚本默认从当前目录向上查找含 `sketch/js/state.js` 的工作台仓库；工作台不在当前目录树里时加 `--repo <工作台根目录>`。

```bash
node "<skill-dir>/scripts/catalog.mjs"
node "<skill-dir>/scripts/catalog.mjs" --role specimen
```

按角色选型，不要凭记忆：

- **光源**：`cwlaser`、`pulsedlaser`、`sclaser`、`ledsource`、`pointsource`、`objarrow`
- **样品**：`sample`（玻片/夹层/薄样）、`stage`（压电台、扫描）、`phaseplate`（相位物体）
- **探测**：`spectrometer`、`detector`、`pmt`、`camera`、`powermeter`、`wavefrontdetector`、`polarimeter`、`autocorrelator`、`generaldetector`、`eye`
- **光纤**：不是元件，是 `beams[].kind:"fiber"`，带 `out0`/`out1` 和 `propagate`
- **其余**：Mirrors / Lenses / Filters & Splitters / Polarization / Dispersive elements / Modulators / Nonlinear Optics / Lab elements 各按类别查

### 3. 先定三个端点，再排光路

先写下：光从哪来（光源）、在哪作用（样品或器件）、到哪读（探测器）。然后按局部 `+x` 传播的方向布置（`rot` 单位度）：

- 光源 `rot: 0` 沿 `+x` 发光；`mirror`、`lens`、`filter` 在 `rot: 0` 时面法线沿 x。
- `sample` 在 `rot: 0` 时通光面是水平面（光沿 y 穿过）；**水平光路要让样品 `rot: 90`**。
- 探测器 `rot: 0` 时接收面朝 −x；光从 +x 方向来时用 `rot: 180`。
- 孔径要大于光束：`lens` 的 `dia`、`sample` 的 `aperture`、探测器的 `aperture`。
- 弱信号（自发拉曼、荧光）用 `nrays: 48`（上限），收集透镜靠近样品并加大口径；默认 14 条射线常常一条都收不到。
- **光纤是光束，不是元件。** `beams[].kind:"fiber"` 的端面宽度是 `width+6`（默认 10 mm），光要进入端面且与光纤轴夹角在 `inputNA` 内才会耦合；`propagate:true` 才会在另一端出射。
- **光源出光口不在中心。** `cwlaser`/`pulsedlaser` 的 `snapPt` 是 `x+52`；把光纤端面放在出光口前方，不要压在光源中心后面，否则光从端面后方射出、根本进不了光纤。
- **收集端透镜要盖住整个回程光束。** 回程口径由前级收集镜决定；耦合镜口径小于它时，边缘光线会掠过透镜，在画布上拉出贯穿全场的直线。图看起来"有光"，其实是漏光，`validate-scene.mjs` 的近场检查发现不了，必须看截图。

元件先用 `createElement` 的默认对象思路构造，再设稳定唯一 `id`、`x`、`y`、`rot`、`label`、`showLabel`、`params`。原生顶层结构为：

```json
{ "app": "optics2d", "version": 1, "elements": [], "beams": [] }
```

先列每条光束的有向路径，再布置元件。分别核实发射、透射、反射、分束、合束、共路及返回方向。多光束体系记录泵浦光、斯托克斯光等各自的入口和终点。用原文型号作器件标签。未知的内部结构用**已注册类型的组合**近似（例如未知镜组用 `lensgroup` 或两片 `lens`），并在记录里说明近似；**不得用 `box` 画光路或样品**。不能以示意图像素推算实物尺寸。

### 4. 样品参数怎么写

- **荧光 / 自发拉曼**：`specimenType: "linear"`，`channels: [{ "kind": "fluor" | "raman", "material": "...", "eff": ..., "nrays": 48 }]`。拉曼斯托克斯线由 `material` 和泵浦波长自动算出（lipid / protein / dmso / pmma / polystyrene / water）。
- **多光子 / CARS / SRS / SHG / THG**：`specimenType: "nonlinear"`，`channels` 写对应 `kind`；CARS 和 SRS 需要两束光在样品处重叠。
- **只吸收的样品**：`specimenType: "absorbing"` + `transmission`，仍用 `sample`，不要用 `box`。
- **背散射/探头式光路**：`transmitExc: false`，让泵浦停在样品处，收集端只留下信号光，避免透射泵浦在画布上继续走。
- 波长、效率等按论文给；论文没给的写进 `limitations`。

### 5. 必跑校验

```bash
node "<skill-dir>/scripts/validate-scene.mjs" <scene.json>
```

它用工作台自己的 `parseSketch` 和 `traceScene` 检查：

- 未知类型、坏坐标、坏场景包络 → 失败；
- 长实线手绘光路、`box` 冒充样品、没有光源 → 失败；
- 追迹后没有来自光源的光段、或所有探测器全黑 → 失败；
- 输出类型清单、光段数、每个探测器的读数与波长。

先跑通模板再改自己的场景：

```bash
node "<skill-dir>/scripts/validate-scene.mjs" "<skill-dir>/templates/traced-specimen.json"
```

该模板是一条 785 nm → 样品（linear / raman）→ 光谱仪的追迹链，光谱仪读出 785 / 885 / 902 / 1011 / 1014 nm。

只有用户明确要求"示意图"时才加 `--schematic`，并在 `source.json` 写明原因。`--schematic` 仍然拦截未知类型、长实线光路和 `box` 样品。

### 6. 来源记录

来源记录至少含 `paper_id`、`title`、`authors`、`year`、`doi`、`pdf_file`、`scenes`、`limitations`。未知值用 `null`。每个 `scenes` 项含：

- `file`、`figure`、`panel`、`pdf_page`（从 1 计）、`scope`；
- `light_model`：`"traced"`（默认）或 `"mixed"`（有不可建模段，需在 `limitations` 说明）；
- `paths`：以元件 id 的有序序列表示各光束及分支，重复经过一个元件时保留重复 id；
- `detector_readings`：实际跑出来的探测器读数（类型、信号、波长），不是估计值；
- `evidence`：按场景内 `element_id` 记录参数或连接、数值、单位、依据页码或图号及状态（文献明确／据图推断／示意布局／软件默认／未知）。

可统一声明所有未另列的坐标和默认参数的状态，避免逐项重复。遇到正文与图冲突时记录两处证据与采用理由，不能确定时保留歧义。

### 7. 浏览器复核

用工作台实际注册表调用 `parseSketch(scene, registry)`，检查归一化后的关键参数、元件数、唯一 id、引用、单位与数值；核查侧车文件名、图号及路径 id 均匹配。再用独立浏览器会话经「打开」载入生成的 JSON，对照原图查看：

- 光束颜色随波长、经过每个器件时连续；
- 没有一截直线跨过元件（那就是手绘）；
- 探测器有读数，且波长与论文一致。

若某段确实无法追迹，画成 `dash:true` 的注释线，并在 `limitations` 说明。无法进行浏览器检查时，明确区分"已通过解析与追迹校验"和"待验收的显示效果"。

### 8. 交付

交付场景 JSON 和来源 JSON，指明工作台应打开前者。报告里贴出 `validate-scene.mjs` 的探测器读数，简述还原范围和影响使用的近似，尤其区分几何示意、可追迹段与定量复现实验。

## 常见失败（先自查）

- 没有 Sources，用手绘实线表示光 —— 追迹器根本没运行。
- `box` 标成"样品" —— 它只挡光，不产生信号。
- `beams` 里全是 `kind:"beam", dash:false` —— 那是画，不是算。
- 探测器全黑但图很好看 —— 光路没对上，回到第 3 步调朝向和孔径。
- 自造 `type` 名 —— `parseSketch` 会报 unknown element type，先跑 catalog。
- 用 `--schematic` 掩盖建模失败 —— 只在用户明确要示意图时使用。
