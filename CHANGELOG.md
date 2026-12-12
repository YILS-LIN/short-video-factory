# Changelog

All significant changes to this project will be recorded in this file.

此项目的所有显著更改都将记录在此文件中。

## [v1.5.0] - 2026-12-12

<!-- i18n:en:start -->

### Video Cover Editor

- Create a cover from the first frame or drag the timeline to pick a shot and fine-tune it with the arrow keys
- Add multiple text layers and adjust the font size, color, outline and position of each layer
- Export a cover image on its own or also save a new MP4 that shows the cover for about 0.1 seconds at the start. Both files go beside the original video, which stays intact

### AI Models

- Search 30+ provider presets, including DeepSeek, Qwen, Doubao, GLM, Kimi, OpenAI and Gemini, with shortcuts to sign up, get API keys and check model documentation
- Generate scripts with locally hosted models using the Ollama and LM Studio presets
- Fetch available models directly from supported providers or enter a model ID manually
- Save multiple configurations, add custom endpoints, drag providers to reorder them and switch models without re-entering credentials
- Test multiple provider connections in parallel and review each result separately

### Network Proxy

- Choose a direct connection, the system proxy or a custom proxy for AI requests, speech synthesis, update checks and announcements
- Use username and password authentication and test the proxy before saving, with separate diagnostics for connection, authentication and certificate errors

### Fixed & Optimized

- Fix full-screen playback and unify video preview styling and control labels across languages
- Prevent accidental dialog dismissal when clicking the backdrop
- Improve the layout of the multilingual README files
<!-- i18n:en:end -->

<!-- i18n:zh-CN:start -->

### 视频封面编辑器

- 直接从视频中选取封面画面，可一键选取首帧，也可拖动时间轴选帧，再用方向键微调
- 支持添加多层文字，分别调整字号、颜色、描边和位置
- 可单独导出封面图片，也可同时另存一份在片头展示约 0.1 秒封面的 MP4 视频。图片和新视频都保存在原视频所在文件夹，原视频保持不变

### AI 模型管理

- 内置 30+ AI 供应商预设，支持搜索 DeepSeek、通义千问、豆包、智谱、Kimi、OpenAI、Gemini 等服务，并提供注册、获取 API Key 和查看模型说明的快捷入口
- 新增 Ollama 和 LM Studio 预设，可使用本地部署的大模型生成文案
- 支持从供应商接口获取可用模型列表，也可手动输入模型 ID
- 支持保存多套配置、自定义接口地址和拖拽排序，切换模型时无需重复填写密钥
- 支持同时测试多个供应商的连接，分别查看测试结果

### 网络代理

- 支持直连、系统代理和自定义代理三种模式，统一管理 AI 模型请求、语音合成、更新检查和公告的网络连接
- 自定义代理支持用户名和密码认证，可在保存前测试连接，区分网络不通、认证失败和证书异常等问题

### 修复与优化

- 修复视频预览全屏播放问题，统一预览样式和播放控件的多语言文案
- 避免误点背景关闭弹窗
- 优化多语言 README 排版
<!-- i18n:zh-CN:end -->

## [v1.4.1] - 2026-11-20

<!-- i18n:en:start -->

### Added

- Add three footage modes: standard segments, longer segments of up to 30 seconds for smaller media libraries, and whole clips for pre-edited footage
- Support stitching clips in filename order, so prefixes like `01-` and `02-` can set the playback order
- Add frame fit options: keep the whole image or crop it to fill the output frame without black bars
- Separate output and editing settings into tabs
- Add a Japanese README

### Fixed & Optimized

- Fix Edge TTS segment length limits when synthesizing long scripts
- Separate leading `<think>` blocks from generated copy by default. If the tag is not closed, the raw output remains viewable but is not used for voiceover
- Fix focus in the prompt editor
- Fix overflow in the output width and height fields
<!-- i18n:en:end -->

<!-- i18n:zh-CN:start -->

### 新增

- 新增标准分段、长分段和整段使用三种模式：素材较少时可用长分段减少画面切换，每段最长 30 秒；预剪好的素材可整段使用
- 支持按文件名顺序拼接素材，可用 `01-`、`02-` 等编号指定播放顺序
- 新增「完整显示」和「裁切铺满」两种画面填充方式，可选择保留完整画面，或裁切以避免黑边
- 将输出与剪辑设置拆为独立标签页
- 新增日文 README

### 修复与优化

- 修复 Edge TTS 合成长文案时的分段超限问题
- 默认将文案开头的 `<think>` 思考内容与正文分离；标签未闭合时可查看原始输出，但不会用于配音
- 修复提示词编辑框的焦点问题
- 修复输出设置中宽高输入框溢出的问题
<!-- i18n:zh-CN:end -->

## [v1.4.0] - 2026-11-09

<!-- i18n:en:start -->

### Added

- Add a dedicated video composition settings dialog with grouped controls, subtitle style preview, and audio selection
- Add estimated output duration to help plan video composition
- Add system language detection and a persistent language preference
- Add generation diagnostics with batch and task context, detailed error tracking, and sensitive-field redaction

### Fixed & Optimized

- Unify subtitle composition through the in-house rendering engine and remove the FFmpeg native subtitle fallback
- Simplify AI API format selection and merge OpenAI chat configuration with automatic migration of existing settings
- Refine the main window size and composition interface layout
<!-- i18n:en:end -->

<!-- i18n:zh-CN:start -->

### 新增

- 新增独立的视频合成配置面板，支持分区设置、字幕样式预览与音频选择
- 新增成片时长预估，便于规划视频合成
- 新增系统语言识别与语言偏好保存
- 新增生成诊断日志，记录批次与任务上下文、详细错误信息，并对敏感字段脱敏

### 修复与优化

- 统一使用自研字幕引擎完成字幕合成，移除 FFmpeg 原生字幕回退路径
- 简化 AI 接口格式选择，合并 OpenAI 对话配置并自动迁移已有设置
- 优化主窗口尺寸与视频合成界面布局
<!-- i18n:zh-CN:end -->

## [v1.3.0] - 2026-10-16

<!-- i18n:en:start -->
### Added

- Expand AI copywriting configuration with support for multiple API protocols, sampling parameters, and copywriting diversity controls
- Add a new subtitle rendering engine, subtitle visibility controls, and SRT export alongside videos
- Enhance batch video composition controls and export operations
- Add in-app update checks with localized release notes and dual-source checking via the Metadata API and GitHub
- Add announcements and diagnostic export

### Fixed & Optimized

- Fix Edge TTS 403 errors caused by authentication changes and improve speech synthesis stability and audio validation
- Optimize video segment selection in large media libraries and improve handling of unreadable media
- Fix video rendering progress calculation and IPC listener cleanup to improve composition stability
- Fix startup update notification timing and improve update-check error messages
- Improve macOS window controls and title bar interactions, and refine interface layout and status indicators
- Include the application version in copied error details and improve anonymous error reporting for troubleshooting
<!-- i18n:en:end -->

<!-- i18n:zh-CN:start -->
### 新增

- 增强 AI 文案生成配置，支持多种 API 协议、采样参数调整与文案多样性控制
- 新增字幕渲染引擎，支持字幕显示控制和随视频同步导出 SRT 字幕文件
- 完善批量视频合成控制与导出操作
- 新增应用内更新检查，按语言展示发布说明，并支持元数据 API 与 GitHub 双源检查
- 新增公告展示与诊断导出

### 修复与优化

- 修复鉴权变化导致的 Edge TTS 403 错误，增强语音合成稳定性与音频校验
- 优化大素材库的视频片段选择性能，改善不可读素材处理
- 修正视频渲染进度计算与 IPC 监听清理，提升合成流程稳定性
- 修复启动时更新通知的时序问题，改善更新检查错误提示
- 改善 macOS 窗口控制与标题栏交互，优化界面布局和状态提示
- 复制错误详情时附带应用版本，完善匿名错误统计，便于问题排查
<!-- i18n:zh-CN:end -->

## [v1.2.2] - 2026-04-07

<!-- i18n:en:start -->
### Fixed & Optimized

- Optimize segment duration acquisition in large media libraries by switching to offscreen metadata probing with cache, reducing undefined duration failures during composition
- Decouple preview rendering from duration dependency and improve random segment selection stability
- Add robust default folder fallback for Windows folder picker (downloads -> desktop -> documents -> home -> cwd) to avoid dialog open failures when downloads path is unavailable
- Add safer TTS audio metadata parsing guards and clearer error messages for invalid duration scenarios
<!-- i18n:en:end -->

<!-- i18n:zh-CN:start -->
### 修复与优化

- 优化大素材库场景下的分镜时长获取，改为离屏读取并缓存 metadata，降低合成阶段 duration 为空导致的失败
- 解耦预览组件与时长依赖，提升随机分镜流程稳定性
- 为 Windows 文件夹选择增加默认目录回退链路（downloads -> desktop -> documents -> home -> cwd），避免下载目录不可用时无法打开选择器
- 增强 TTS 音频元数据解析兜底与错误提示，避免无效时长引发不明确报错
<!-- i18n:zh-CN:end -->

为方便大家下载，传了一份网盘，可以订阅链接，会同步更新：
百度网盘：https://pan.baidu.com/s/1o-vGG_bli8NrhCbyT_8sGA?pwd=mi4c
夸克网盘：https://pan.quark.cn/s/8f958543d20e?pwd=8qe3

## [v1.2.1] - 2026-03-12

### Added

- Add anonymous event reporting in the Electron main process for key workflow events

### Fixed & Optimized

- Fix BGM filename matching edge cases during media selection
- Resolve voice truncation caused by loudness normalization when adding BGM
- Fix TTS audio metadata parsing by specifying mimeType to avoid format detection failures
- Fix synthesis flow when BGM folder is missing and optimize related error handling
- Upgrade AI SDK dependency

### 新增

- 增加主进程匿名统计上报，覆盖关键流程事件

### 修复与优化

- 修复素材选择过程中 BGM 文件名匹配边界问题
- 解决添加 BGM 后因响度归一化导致语音截断的问题
- 通过指定 mimeType 修复 TTS 音频元数据读取，避免自动识别格式失败
- 修复 BGM 文件夹不存在时合成流程未正确中断的问题，并优化相关异常处理
- 升级 AI SDK 依赖

## [v1.2.0] - 2026-01-22

### Added

- Add error details copy button
- Automatically stop the previous sound when trying to play the next sound in the text
- Better background music and vocal volume balance control

### Fixed & Optimized

- Implementing Unicode Non Space Sentence System Matching
- Solving the problem of non Chinese subtitle sticking
- Cancel subtitle segmentation length limit
- Fix EdgeTTS synthesis failure issue
- Adjust UI Text

### 新增

- 增加报错详细信息复制按钮
- 试听文本播放下一个声音时，自动停止上一个
- 更好的背景音乐和人声音量均衡控制

### 修复与优化

- 实现Unicode非空格断句语言体系匹配
- 解决非中文字幕黏连问题
- 取消字幕分割长度限制
- 修复EdgeTTS合成失败问题
- 调整UI文本

## [v1.1.10] - 2025-10-22

### Added

- Add MAC embedding FFmpeg support

### Fixed

- Resolve the error of not setting BGM folder
- Resolve the issue of reporting errors when there are non mp3 files in the BGM folder
- Remove the restriction that the total duration of video materials should not be shorter than that of voice
- Optimize some details

### 添加

- 增加MAC嵌入FFmpeg支持

### 修复

- 解决不设置bgm文件夹报错
- 解决 BGM 文件夹存在非 mp3 文件时报错问题
- 移除视频素材总时长不的短于语音的限制
- 优化一些细节

## [v1.1.1] - 2025-08-26

### Fixed

- Fix MAC copy and paste shortcut key failure issue

### 修复

- 修复MAC复制粘贴快捷键失效问题

## [v1.1.0] - 2025-08-22

### Added

- Multi-Language Support

### 添加

- 多语言支持

## [v1.0.1] - 2025-08-12

### Fixed

- 修复混剪片段与语音时长不一致问题
- 修复渲染卡帧问题

## [v1.0.0] - 2025-08-08

### Added

- 发布第一个正式版本
- 支持使用大语言模型生成文案（推荐免费的GLM-4.5-Flash）
- 支持使用EdgeTTS免费合成语音
- 支持视频分镜自动混剪
- 支持渲染合成视频
- 支持自动化批量任务
- 美观的UI界面

## [v0.7.12] - 2025-08-08

### Added

- 构建测试
- 跨平台: macOS dmg, Windows exe, Linux AppImage.
