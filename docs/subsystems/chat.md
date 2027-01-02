# AI 聊天与多云

[聊天页](../../web/src/AiChatPage.tsx)和[工作区输入框](../../web/src/WorkspaceChatInput.tsx)通过 [sendAiChatMessage](../../web/src/api.ts) 请求 `POST /api/chat/send`。Worker 使用 D1 的 `ai_chat_sessions` 存储会话设置与摘要，`ai_chat_messages` 保存完整消息。

[聊天路由](../../cloudflare/src/routes/chat.ts)处理发送、取消、会话、轨迹和附件。[工具与角色](../../cloudflare/src/routes/chatSettings.ts)、[技能](../../cloudflare/src/routes/skills.ts)、[助手与语音](../../cloudflare/src/routes/assistant.ts)、[MCP](../../cloudflare/src/routes/mcp.ts) 和[模型提供商](../../cloudflare/src/routes/providers.ts)分别管理配置接口。

## 对话输入栏

[聊天页](../../web/src/AiChatPage.tsx)输入草稿时复用历史消息和附件。工作区输入框、聊天、扩展与定时任务共用[模型列表](../../web/src/aiChatModels.ts)计算，供应商、设置、绑定或思考强度变化才重新计算。工作区回复按需加载 Markdown，助手配置在首次进入时加载。

- 工作区输入框、普通聊天和多云对话共用[消息输入框](../../web/src/ChatMessageInput.tsx)和[模型与思考强度选择器](../../web/src/ChatModelSelect.tsx)。[共用样式](../../web/src/styles.css)里的 `.chat-bar` 统一单行高度、圆角、内边距和阴影，[深色主题](../../web/src/frosted-workspace.css)也共用同一套背景和边框。各入口单独控制宽度。普通聊天和多云对话中，手动或自动换行后，正文占满整行，滚动条靠右，加号和发送等操作独占底栏。右上角可放大或收起编辑区，保留草稿和附件。清空或发送后恢复单行布局。
- 「＋」提供[图片和文件](#图片和文件)和中英文[听写](../../web/src/useChatDictation.ts)。回车发送，Shift + 回车换行，输入法选词时不发送。
- 普通主聊天受理后可继续输入文字、选择或拖入文件、粘贴图片和长文本。空草稿显示停止按钮，有文字或附件时按回车或点「加入队列」。[待发列表](../../web/src/ChatQueue.tsx)在输入栏上方显示顺序和文件名，支持编辑文字、移除整条消息和暂停后继续发送。多云和侧聊保持原有发送方式。
- 普通聊天和多云对话的[消息滚动区](../../web/src/components/ui/message-scroller.tsx)占满聊天面板宽度，滚动条贴着面板右边缘。[聊天布局](../../web/src/ai-chat.css)单独限制消息列和输入栏的宽度。
- [新聊天布局](../../web/src/ai-chat.css)仅在 `.ai-chat-stage.is-empty` 下按窗口宽度缩放输入栏，最宽与消息列同宽（768px），窄屏保留工作区两侧留白。输入栏聚焦时保持原有边框，不额外高亮。首次发送时，[聊天页](../../web/src/AiChatPage.tsx)记下输入框的位置和尺寸，在消息出现时将它平滑移到底部并调整到与消息列等宽。后续发送、打开历史对话或开启「减少动态效果」时跳过动画。
- [App](../../web/src/App.tsx) 统一配置[工作区输入框](../../web/src/WorkspaceChatInput.tsx)，默认向多云提问。计划、博客、日记、健康、攒钱、人生地图等页面直接共用这个入口。聊天页的「更多」、助手配置和多云日记复用同一组件。普通聊天和多云对话使用当前会话的输入框，切换到轨迹时也只显示一个输入栏。
- 工作区输入框和气泡悬浮在主栏底部。整页滚动时，输入框通过 `sticky` 定位。聊天子页的输入框独立定位，[输入框组件](../../web/src/WorkspaceChatInput.tsx)用 `ResizeObserver` 将包含附件、提示和间距的实际高度写入父容器的 `--workspace-chat-height`。列表可以从输入框下方滚过，只有滚动内容的末尾为它留出空间。[定时任务](scheduled-tasks.md)的列表和详情分别处理。
- 工作区输入框和上方提示相对浏览器窗口水平居中。左侧导航宽度和博客大纲的开合不改变中心位置。空间不足时输入框缩窄，保留与导航的间距。双箭头按钮不随多行草稿拉高。收起时，输入栏从左侧缩短，右端按钮移到工作区右下角，成为 52 × 52px 的气泡。气泡与主栏右边缘之间保留工作区边距，不受正文最大宽度限制。窄屏上按钮已靠右时原地收起。收起会结束听写并保留当前草稿和附件，手动展开时焦点回到输入框。
- [收起偏好](../../web/src/useWorkspaceChatPreference.ts)在输入框挂载、页面回到前台和窗口获得焦点时读取账号设置。点击后立即切换并按先后顺序保存。同浏览器其他标签页通过 `storage` 事件同步，不抢焦点。读取失败时沿用[本地偏好](../../web/src/localPreferences.ts)，写入失败时提示用户。只同步收起状态，草稿和附件留在当前页面。
- [工作区接口](../../cloudflare/src/routes/workspace.ts)在登录后提供 `GET` 和 `PUT /api/settings/workspace-chat`。单账号部署在 D1 的 `settings` 表中使用 `workspace_chat_collapsed` 键，写入时只接受布尔字段 `collapsed`。未设置时读取结果为 `{ "collapsed": null }`。本机已收起时将该选择存入账号，未做过选择的设备默认展开，不写入默认值。已有账号设置时以账号为准。
- [博客](blog.md)的文章列表、新建和编辑页共用同一个工作区输入框。切换文章时保留提问草稿，发送时不会自动附带文章标题或正文。桌面和手机上分别检查提问、回复和文章保存，确认两个表单互不干扰。
- 聊天页右侧依次按状态显示麦克风、发送或停止按钮。普通聊天的「＋」还提供助手角色和上下文开关。切换会话或离开聊天区时取消听写，迟到的结果不会写入新草稿。
- 普通「新聊天」从无角色开始。[输入框](../../web/src/ChatMessageInput.tsx)键入 `@` 或 `＠` 后，[角色列表](../../web/src/useChatRoleMention.tsx)只显示已启用的匹配项。点击或用方向键和回车选中后，角色显示在输入框上方，正文保留其余文字。也可以在消息开头写完整的 `@角色名 问题`。再选一次可切换，点标签的 × 可取消。生成中排队的追问沿用当前角色。见[输入测试](../../web/test/chat-role-mention.test.mjs)。
- [普通会话](../../cloudflare/src/aiChat.ts)以空字符串保存无角色，更新时省略 `persona` 沿用本会话的选择，传空字符串取消。历史会话保留已保存的角色。无角色时[聊天扩展](../../cloudflare/src/chatExtensions.ts)跳过角色和性格指令，保留基础提示词和工具。见[会话与模型请求测试](../../cloudflare/test/chat-runs.test.mjs)。
- 输入栏显示模型名和思考强度，空间不足时优先保留强度。点击后展开强度面板，用滑块调节，回转箭头清除手动选择。没有可调档位时隐藏滑块和重置按钮。
- [滑块和填充条](../../web/src/styles.css)同步移动到所选档位，拖动时缩短过渡时间。展开面板时直接显示当前档位。到达最后一档时，强度文字和滑条渐变为紫色，光点持续漂动。调低后恢复蓝色。开启「减少动态效果」时跳过过渡，光点保持静止。
- 点面板里的模型名，模型列表在同一位置替换面板。「默认」使用 [getChatModels](../../web/src/aiChatModels.ts) 为新聊天解析出的模型，无法确定默认模型时隐藏该项。工作区输入框、普通聊天和多云对话分别保留当前选择，只有手动选择且当前模型支持的档位才随消息传入 `reasoningEffort`，不改写默认配置。

## 图片和文件

- 计划总览、普通聊天和多云对话共用[输入框](../../web/src/ChatMessageInput.tsx)和[附件卡片](../../web/src/ChatAttachments.tsx)。支持「＋ → 添加图片或文件」、拖到输入框和粘贴截图。非空文本粘贴达到 2,000 字或 12 行时自动生成 TXT。读取期间显示进度，完成后整批加入草稿。输入框内和已发送消息中的图片显示为 120 × 120 像素的圆角缩略图，点击可查看完整图片。输入框内的图片在鼠标悬停或键盘聚焦时，右上角显示移除按钮，触屏设备上常显。文档保留文件名和说明，可翻阅 PDF 或查看提取内容。仅发送附件时系统补充阅读请求。普通聊天和多云对话发送期间，在用户消息上方靠右显示附件：图片沿用同样的方形缩略图，仅在等待上传或受理时叠加「发送中…」，服务器受理后立即恢复普通缩略图并可用本地数据预览；其他文件使用带文件名和发送状态的附件卡片，受理后恢复为可查看的附件卡片。消息写入会话后改用已保存的附件。
- 草稿和已发送的图片、PDF 共用 [ImagePreview](../../web/src/ChatAttachments.tsx)。已保存的缩略图和预览图读取失败后，等待 600 毫秒自动重试一次。仍然失败时，原位显示「重新加载」按钮。切换会话或翻页会清除上一次的失败状态。见[附件加载测试](../../web/test/workspace-chat.test.mjs)。图片和 PDF 页面在不透明的纯黑背景上居中显示，点击切换适应窗口和原始尺寸。只有多页 PDF 显示翻页控件，翻页后恢复适应窗口。点击空白处、右上角关闭按钮或按 Esc 退出预览。
- 文本和代码共用[正文视图](../../web/src/styles.css)（`.attachment-editor`），桌面使用[大弹窗](README.md#弹窗尺寸)，宽度不超过 640px 的视口使用全屏。文件名作为无障碍标题。修改后可保存或取消，Esc 放弃本次编辑。合并后不超过 4,000 字时可放回输入框。已发送的附件只读。
- [浏览器导入](../../web/src/chatFileImport.ts)按需加载解析库。图片用浏览器解码，最长边 2,000 像素，转换为 PNG 或 JPEG，动图仅保留静帧。PDF.js 提取带页码的文字和页面图，[Vite](../../web/vite.config.ts)提供字符映射、字体和解码资源。Mammoth 提取 DOCX 正文。SheetJS 将 XLS、XLSX、CSV 和 TSV 转成带工作表名、行号和列标的文本。纯文本和代码按 UTF-8 解码。普通聊天随提取内容一并上传关联的原件，多云对话只发送提取内容和图片。
- [附件限制](../../shared/chatAttachments.mts)为每条消息最多 4 个文件，导入前单个文件上限 20 MiB。正文合计不超过 512 KiB。图片及 PDF 页面合计最多 40 张，Base64 编码后每张上限 1.5 MiB，合计上限 6 MiB。Worker 校验类型、大小与图片签名。[附件正文和页面图](../../cloudflare/src/chatAttachments.ts)写入私有 R2，对象键与文件信息随消息同批写入 [D1](../../cloudflare/migrations/0045_ai_chat_attachments.sql)，[图像按页存储](../../cloudflare/migrations/0046_chat_attachment_images.sql)，删除消息时级联清除。历史列表只返回元数据。`GET /api/chat/sessions/:id/attachments/:path` 读取文字，追加 `/pages/:page` 按页返回图像。两者均限制在所属会话，`mascot` 对应当天的助手会话。
- 本轮独立图片通过 [DSH 消息](../../cloudflare/src/agent/loop.ts)的图像块随提问直发。模型由 [DSH 官方 Pi-AI 适配器的供应商目录](../../cloudflare/src/modelWindows.ts)按地址和 ID 判断，明确只支持文本的模型拒绝新图，未知模型交给所选接口判断。供应商拒绝工具时，仅图片和正文的请求可保留图片重试。模型输入预算按每张图片 1,372 Token 预留。轨迹记录附件清单和返回文字，不写入图片数据。
- [文件工具](../../cloudflare/src/chatFileTools.ts)沿用 [Pi v1.7.0](https://github.com/earendil-works/pi/tree/v1.7.0/packages/coding-agent/src/core/tools) 的只读工具接口，`path` 是当前会话内的标识。除独立图片外，模型先看到清单。`ls` 分页列出附件，`grep` 搜索提取文本，`read` 按行读取，行号从 1 开始，截断时提示续读位置，超长行可指定 `column`。表格可按 `sheet` 和 `range` 读取（如 B2:D10）。历史图片和 PDF 指定页（`page`）由工具返回图像块，扫描页没有 OCR 搜索。
- 三项工具默认按需开启，独立于计划与戒烟开关。无附件的会话和定时任务不加载文件工具。新文档和文本依赖搜索或读取工具。两者都关闭、上下文不足或供应商拒绝所需工具时，发送失败时保留原问题和附件，点「编辑问题」可恢复草稿。

### 交付文件卡片

[artifactLinks](../../cloudflare/src/chatArtifacts.ts)在回复正文末尾追加 docx、xlsx、pptx、pdf 链接，多个文件时再追加「打包下载 ZIP」。[ChatMarkdown](../../web/src/ChatMarkdown.tsx)先用 [splitReplyDelivery](../../web/src/chatFiles/artifacts.ts) 从末尾还原正文和交付文件，再把文件交给 [ReplyFiles](../../web/src/chatFiles/ReplyFiles.tsx)：每项显示对应格式的图标、去掉扩展名的标题和「文档 · DOCX」等类型说明；卡片主体沿用原链接点击行为，普通聊天中打开右侧预览，没有文件面板的入口按原下载地址下载；右侧按钮单独下载，多个文件时在下方显示「全部下载」。正文、普通链接或任何不完整的末尾块都保持 Markdown。旧消息在渲染时解析，不需要迁移；文件面板、摘要和「输出」列表继续用 [replyFiles](../../web/src/chatFiles/artifacts.ts) 读取同一批链接。下载按钮在桌面悬停或键盘聚焦时显示，触屏常显。普通聊天的[预览拦截](../../web/src/chatFiles/ChatFiles.tsx)只处理卡片主体，不拦截带 `download` 的下载按钮和 ZIP 链接。[回复文件测试](../../web/test/chat-reply-files.test.mjs)和[交付解析测试](../../web/test/chat-files.test.mjs)覆盖卡片、打包下载、普通链接回退和点击分工。浏览器中检查深浅主题、桌面和手机宽度、单文件与多文件、卡片打开预览、下载按钮和「全部下载」；侧聊、多云和定时任务历史沿用同一套卡片。

## 多云对话的助手信息

[工作区左上角](../../web/src/App.tsx)在助手头像下方显示当前聊天性格。标签读取 [useMascotSettings](../../web/src/useMascotSettings.ts) 的 `selectedPersonality`，设置尚未读到时不显示，切换时随选择更新，保存失败时恢复原值。在 AI 聊天中点头像可打开助手对话。更换助手角色可从对话的「助手信息」或「助手配置」进入。

[首次配置引导](../../web/src/MascotSetup.tsx)按当前浏览器和账号自动显示一次。供应商和助手设置都读取成功后，按新聊天的规则检查可选文本模型。没有可选模型时，左上角助手通过[对话气泡](../../web/src/MascotReplyBubble.tsx)邀请用户改名和配置模型。引导使用浏览器的中文语音朗读气泡，独立于总览的朗读开关，无需配置语音供应商。语音引导单独记录展示状态，之前只看过文字引导的账号也有一次机会。点喇叭可以重听，关闭气泡即停止朗读。设备不支持朗读时保留文字和配置入口。引导期间暂停总览的自动开场。

点「去配置模型」进入个人设置的文本模型页，填写新名字后可以单独保存，也可以保存后直接去配置。名字沿用[助手外观偏好](../../web/src/useMascotAppearance.ts)。点「稍后再说」、气泡外部或按 Esc 可关闭，刷新和重新登录不重复显示。已有可选模型时跳过自动引导。

[普通聊天和多云对话](../../web/src/AiChatPage.tsx)以及[工作区提问栏](../../web/src/WorkspaceChatInput.tsx)无可选模型时，点[「暂无模型」](../../web/src/ChatModelSelect.tsx)或提交非空草稿可再次打开引导。输入栏上方不显示配置说明，唤起引导不提交聊天请求，保留输入内容和附件。配置读取失败仍可重试，原绑定失效但还有可选模型时提示重新选择。见[工作区测试](../../web/test/workspace-chat.test.mjs)。

[助手信息](../../web/src/MascotChatProfile.tsx)只在多云对话中显示。顶栏按钮与[快捷导航](../../web/src/SidebarQuickRail.tsx)的「个人设置」使用同一图标。点击时卡片从右侧滑入，收起时向右滑出。开启「减少动态效果」后直接切换。

窗口至少 1440 × 520 像素时，卡片默认展开在消息列右侧。[聊天布局](../../web/src/ai-chat.css)让消息列和输入栏同步移动，保持等宽。收起后卡片不接受点击和键盘焦点。空间不足时使用相对视口定位的[弹出面板](../../web/src/components/ui/popover.tsx)，开合时不带动页面横向滚动。

性格和思考并排，模型单独一行。各菜单与卡片等宽，常规高度下沿卡片下缘展开，低于 520 像素时跟随触发按钮定位。性格按[预设顺序](../../shared/mascotPersonalities.mts)排成两列，图标和名称一起显示，选中项带底色和勾。选择后留在当前对话。

- [每日对话](../../cloudflare/src/mascotConversation.ts)的 `GET /api/assistant/conversation` 响应包含 `persona`，用发送消息时的 [resolveMascotRole](../../cloudflare/src/aiChatRoles.ts) 按当前配置解析。即使今天尚未发言或中途换了角色，也能显示下一轮的选择。前端按角色 ID 查名称和停用标记。启用自定义角色时，[聊天扩展](../../cloudflare/src/chatExtensions.ts)跳过性格指令，卡片提示「回复口吻跟随角色」。
- 角色和性格通过 [useMascotSettings](../../web/src/useMascotSettings.ts) 单独保存，保存失败时恢复已保存的值并用[浮动提示](../../web/src/components/ui/toast.tsx)说明原因。设置面板中的保存、启停和测试失败统一使用浮动提示；字段校验、加载失败和未保存提示保留原位。多云只读取独立的 `mascotPersona`，未设置时使用「通用助手」。见[设置测试](../../web/test/mascot-settings.test.mjs)。使用自定义角色时仍可切换性格，控制总览上的搭话频率。
- 小窗和输入栏共用[模型列表](../../web/src/ChatModelSelect.tsx)、[可用档位](../../web/src/aiChatModels.ts)及聊天页的选择状态。只修改当前多云对话的模型和思考强度，可以恢复模型默认强度。未选择模型时隐藏思考行，模型不支持调整时显示「模型默认」。

## 助手表情

[表情栏](../../web/src/MascotExpressionPanel.tsx)位于「助手配置」的语音朗读上方。33 种表情分为喜悦与问候、回应与情绪、思考与观察、等待回复、对话和日常六组，共用一个预览玩偶和一套编辑控件。进入助手配置后在浏览器空闲时预先挂载，若尚未准备则在首次展开时挂载。面板使用共用的下拉过渡，收起后保留实例和选中项，重新展开不自动播放。点击表情名会切换配置并播放，点击玩偶可停止或重播。「预览本组」按列表顺序依次播放，每个动作结束后切换到下一项。切换表情或组、调整滑块、重置和收起面板都会中断原预览。预览使用当前主题的皮肤和独立头像，关闭实际触发后仍可预览，不影响业务操作和左上角头像的冷却时间。

[外观偏好](../../web/src/useMascotAppearance.ts)按动作名把数值写入当前浏览器的 `four-plans-mascot-expressions`，把开关和触发场景写入 `four-plans-mascot-expression-rules`。未设置或无效的单项使用[默认值](../../web/src/mascotExpressions.ts)。重置同时恢复该项的数值、开关和场景。30 种表情可在适用场景中多选，至少保留一个场景。待机控制空闲环顾，睡觉控制自动入睡（30 至 600 秒，默认 120 秒），醒来控制点击或按键自动唤醒。唤醒预览先入睡。

[左上角头像](../../web/src/interactions.tsx)按打招呼、完成计划、收到回复、戒烟记录成功、操作失败、戒烟提醒、等待回复、正在输入、语音听写、语音朗读十种场景触发。[调度器](../../web/src/boopFaceScheduler.ts)从当前场景启用的表情中随机选择，优先避开最近三项，无候选时不播放。完成计划仍有 28 秒冷却和 35% 触发概率。[工作区输入框](../../web/src/WorkspaceChatInput.tsx)和[聊天页](../../web/src/AiChatPage.tsx)都上报听写状态。听写优先于朗读、等待和输入。新请求可以打断旧反馈，快速回复刚触发的反馈优先于上一帧的等待状态。

预览和实际触发共用播放逻辑。开心庆祝、爱心、得意弹跳、鞠躬、沮丧和警惕按成形后的停留时间设置，完整动画估算另加准备、进入和恢复时间。15 种完整动作只在上一轮正常结束后重播，最多三轮，减少动态效果时只播一轮。BoopFace 0.9.0 的 [pnpm 补丁](../../patches/boopface@0.9.0.patch)按实例调整停留阶段，并让「无聊」等左右张望结束后再完成。升级时须重新核对动画分段与 `baseMs`。九种持续动画默认跟随实际状态，预览时限时演示，设置 1 至 30 秒上限后在时间或状态先结束时停止。

## 助手配置与主动搭话

[助手配置](../../web/src/MascotSettingsPanel.tsx)将聊天性格与助手角色并排显示。性格选择框下方不显示搭话频率，搭话间隔在「更多 → 插件 → 性格」中查看或调整。性格通过 `PUT /api/assistant/settings` 保存到 [mascot_chat_settings](../../cloudflare/src/assistant.ts)。总览不再读取浏览器里的主动聊天开关。

- [总览](../../web/src/usePlanOpening.ts)优先检查到点的计划提醒。其余开场由[聊天性格](../../shared/mascotPersonalities.mts)决定。默认「随和」。已配置聊天模型时，每次登录首次进入总览会请求一次 `welcome`，之后按性格的间隔和操作触发概率搭话。
- 登录问候通过[搭话接口](../../cloudflare/src/mascotSmallTalk.ts)，按北京时间、性格和[近期多云日记](diary.md#登录问候)生成。浏览器在发起请求时记下本次登录已尝试，刷新不重复生成。等待问候时暂缓重要计划开场，到点提醒仍可打断。生成失败或取消后跳过本次问候。用户接话时[校验签名](../../cloudflare/src/chatOpening.ts)，按看到的问候原文保存。
- 每种性格都有独立的 `proactive` 开关，默认只有「沉默寡言」关闭。设置未读到或开关关闭时跳过问候、重要计划开场和所有闲聊。关闭时取消生成并撤下还没接话的普通开场，保留到点提醒和用户发起的对话。[搭话接口](../../cloudflare/src/mascotSmallTalk.ts)在调用模型前也检查开关。
- [语音朗读](../../web/src/MascotSpeechPanel.tsx)在一行内显示开关、音色、试听和配置入口。弹窗中可选择供应商、模型和音色，试听不保存。保存后才可在[本机](../../web/src/useMascotAppearance.ts)开启自动朗读。

[主动关心](../../cloudflare/src/mascotCare.ts)默认关闭。已配置「主动搭话与关心」使用的模型、允许主动搭话且开启 `careEnabled` 时，仅在真实登录问候和定时搭话中启用。预览、操作和完成场景不进入关心流程。Worker 先检查频率，符合条件才为主动关心加载手写记忆及已授权的[日记片段](diary.md#登录问候)。登录问候和主动关心不查询计划或打卡进度，也不依赖聊天工具的开关。关闭主动关心或未到间隔时保留原有普通搭话。到点提醒仍由看板优先处理。

[搭话接口](../../cloudflare/src/mascotSmallTalk.ts)在原有一次模型请求中附带角色、性格、日期、可用记录和允许话题。模型选择 `care`、`chat` 或 `silent`。静默、格式不符、无记录却提出关心或话题不允许时返回 JSON `null`，[总览](../../web/src/usePlanOpening.ts)跳过本次展示。只有有效且未重复的关心才写入 `settings.mascot_care`，保存最近日期和话题名称去空白、转小写后的哈希及日期。按北京时间每 1、3 或 7 天最多一次，同名话题至少间隔 7 天。话题留空时由模型命名，近义词不会自动合并。关心标记和原文一起签名，接话时允许按需查记录，普通闲聊首轮仍默认关闭查询。见[权限、静默、频率和接话测试](../../cloudflare/test/mascot-actions.test.mjs)。

## 性格设置

[更多 → 插件 → 性格](../../web/src/MascotPersonalitiesPanel.tsx)、助手配置和多云的助手信息共用[预设清单](../../web/src/personalityChoices.ts)。性格页按自定义名称、系统原名、英文标识和当前回复口吻搜索。点「使用」单独保存 `personality`，失败时恢复原选择。

- 点击卡片打开[性格编辑表单](../../web/src/PersonalityFields.tsx)。表单通过 [personalityTuning](../../shared/mascotPersonalities.mts) 将保存的字段叠加到各自的系统默认值上。性格标识不变。「基本设置」可改名称、图标、回复口吻和到点提醒。名称最多 16 个字符，图标从 16 个预设中选择。[聊天](../../cloudflare/src/chatExtensions.ts)和[多云日记](../../cloudflare/src/mascotDiaryWriter.ts)按有效名称和口吻组装指令。自定义角色继续使用自己的聊天口吻。
- 「主动搭话」可修改重要计划、搭话偏好、间隔和操作触发概率。间隔以秒显示，保存时换算成分钟。关闭开关不清除任何配置，仍可编辑。
- 「生成规则」分别编辑登录问候、定时、操作后和任务完成后四个场景的提示词。登录问候使用 `scenePrompts.welcome`，未设置时采用默认提示词，原固定问候不再使用。只在生成闲聊时发送对应场景、回复长度要求、字数上限和避重规则。[开场记录](../../shared/planConversation.mts)按配置保留最近的搭话。默认字数上限为 200 字（1–500），默认避重范围为最近 6 条（0–12）。设为 0 时不发送近期内容或避重规则。模型负责根据规则变换话题，Worker 拒绝空内容、超长内容和避重范围内完全相同的搭话。已生成的合法开场在修改规则后仍可接话。
- 编辑卡片不切换性格。「恢复默认」先在表单中填回该性格的默认值。点「保存」才将[调整结果](../../web/src/personalityEdits.ts)写入 `personalityOverrides`。[保存接口](../../cloudflare/src/assistant.ts)整体替换这张表，恢复默认时只移除对应项，保留其他性格的修改。取消或关闭不写入，保存失败时保留草稿。
- 「全部重置」确认后同时提交空的 `personalityOverrides` 和系统默认的 `personality`（随和）。角色、模型、对话和日记保持不变。

## 搜索历史和确认改期

[聊天扩展](../../cloudflare/src/chatExtensions.ts)只在用户发起的多云对话中提供 [read_history](../../cloudflare/src/mascotHistory.ts) 和 [propose_reschedule](../../cloudflare/src/planProposal.ts)。要求本轮启用记录查询，扣除图片后的输入预算至少 2,400 token。read_history 开关控制历史查询。按来源、日期范围和关键词倒序分页，可用 alternatives 补充最多 3 种说法，按字面匹配任意一项，按预算每页 1–4 条，每条最多 360 个字符，默认定位到命中附近，支持按偏移续读。多云记忆只查已保存的正文，个人日记另需授权。两类日记均在分页前过滤[已清空或仅含空白的正文](diary.md#多云记忆)。历史检索的计划来源和改期草案受「查看近期计划」（`read_plans`）开关控制；`read_plan_board`、`update_plan`、`set_plan_completion` 和 `set_plan_state` 还需同时开启「查看计划总览」。计划按开始日期筛选，含已完成、过期或搁置的计划，不含手动删除项。搁置项标注 `shelved: true`，不参与近期计划提示和改期。关闭「查看近期计划」后，历史检索不再提供 `plans` 来源，`read_plan_board` 和三个 task 工具也会停用。

生成改期草案还需开启 `propose_reschedule`、`read_history` 和 `read_plans`，关闭后不撤回已有草案。模型只能提出改期草案。[迁移 0058](../../cloudflare/migrations/0058_chat_proposals.sql)给聊天消息增加可空的 proposal_json。发送成功时保存助手消息和草案，同时将同一会话上一份待确认草案标为失效。下一轮上下文和摘要包含具体改动与决定，方便补充要求。取消发送或模型失败不提交新草案。

[工作区回复气泡](../../web/src/WorkspaceChatInput.tsx)可以跳到[当天对话](../../web/src/AiChatPage.tsx)。[确认卡片](../../web/src/PlanProposalCard.tsx)展示任务、原时间范围、目标日期和提醒。POST /api/assistant/proposals/:messageId 只接受 apply 或 cancel 决定。改期时服务端只使用当天多云会话已保存的待确认草案，在一次 D1 batch 内校验所有任务状态和版本、更新决定和执行改期，冲突返回 409。详见[看板写入](board.md#写入与刷新)和[接口测试](../../cloudflare/test/mascot-actions.test.mjs)。

## 会话与上下文

- [aiChat.ts](../../cloudflare/src/aiChat.ts) 的 `sendAiChatMessage` 按会话所属的 `space` 选择路径。普通聊天可新建或按 ID 续聊。多云使用 [mascotSessionId](../../cloudflare/src/mascotConversation.ts) 按北京时间日期确定当天会话，看板接话也写入这条会话。
- [定时聊天](scheduled-tasks.md#定时聊天)同样调用 `sendAiChatMessage`。新会话以任务名称为标题，用户消息保留任务说明原文。点「打开聊天」重新读取会话，使用 `MessageScroller` 定位到选中轮次的任务说明和回复，后续可直接发消息。
- `includeContext` 控制这一轮能否使用内置的计划和戒烟记录。多云还会单独读取[手写记忆和已保存的多云日记](diary.md)。跨天后从新的会话读取聊天历史。
- [loadChatContext](../../cloudflare/src/chatCompaction.ts) 按 D1 行号分页读取摘要边界后的全部历史，再应用角色过滤。普通聊天、多云和定时聊天共用 D1 的原文、摘要与进度。用同一模型最近一次实际上报的上下文用量加后续内容估算本次输入。没有统计时，合计指令、工具、旧摘要、未压缩历史和本轮输入。
- [计量](../../cloudflare/src/agent/context.ts)使用 DSH 的 `dsh-token-meter/estimate`。输入预算另按每个汉字一个 Token 估算。历史保留目标只计文字和图片，排除消息结构开销。[摘要补丁](../../patches/@deepseek-ai__dsh-compaction-basic@0.4.0-rc.2.patch)只导出包内已有的 `summarizeWithLlm` 和 `COMPACTION_INSTRUCTION`，便于在保留 D1 保存边界的情况下调用同一版本的摘要生成器。升级时同步核对两个导出和[前端源码定位](../../web/scripts/chatExtensionSource.ts)。
- [窗口计算](../../shared/chatWindow.mts)取完整窗口与独立最大输入中较小的已知值。自动压缩阈值为该值减去预留量。模型设置了压缩阈值时，取它与自动阈值中较小的一项。预计用量严格超过实际阈值时触发。`DEFAULT_COMPACTION_SETTINGS` 默认预留 16,384 Token，保留目标 20,000 Token。小窗口的预留量最多为上限的四分之一（向上取整），保留目标最多为一半（向下取整）。例如 1,000,000 的自动阈值为 983,616。主请求另按输出限制核算可用输入，不重复从压缩阈值扣减回复额度。两种上限均未知时，单独填写的压缩阈值仍生效，未填则跳过预防压缩。此时[工具读取预算](../../cloudflare/src/agent/context.ts)仍单独限制附件文本每页 3,000 字符、技能目录 3,000 Token 和单篇技能正文 6,000 Token。
- `retainedStart` 从当前提问和图片向前计量，达到保留目标时，用第一条保留原文的 ID 反查 D1 边界，避免被角色过滤掉的消息改变偏移量。若切分点落在问答中间，单独概括前半轮。无可切分前缀或保留部分仍超出请求预算时，概括全部可用历史，保留本轮提问。原文始终可查。
- [摘要请求](../../cloudflare/src/chatSummary.ts)使用与前端共用的[中文模板](../../shared/summaryTemplates.ts)。[辅助调用](../../cloudflare/src/chatAuxiliary.ts)在临时 Agent 中向 DSH 传入摘要指令、过滤后的历史和旧摘要。DSH 追加交接指令并通过所选摘要模型生成摘要。仅在摘要请求本身超出上限时分批，单条过长时按字符切分，每批接续上一批的摘要。全部成功后随主回复一起保存新摘要和边界。失败或输出被截断时，沿用旧进度和能放下的近期原文。
- **应急压缩**。主回复在预估阈值以下也可能被供应商拒绝。[模型流](../../cloudflare/src/chatStreams.ts)先采用 DSH `toStreamChunks` 的结束判定，再用适配器的 `mapStopReason` 补充识别协议层截获的错误。[聊天传输](../../cloudflare/src/chatStreams.ts)配合官方适配器保留 OpenAI 和 Anthropic 返回的结束原因及用量，包括空正文和独立的流式用量帧。输入超窗但返回 stop、窗口已满且零输出的 length 均优先按超限处理。失败尝试保留用量，不写入下一步模型上下文。已输出正文时返回明确的超限错误，不重发。当前失败请求尚未输出正文、会话仍有历史原文时，以零保留目标调用 DSH，把剩余可用历史合并进摘要。已有本轮预防摘要时从其边界继续。成功后[循环](../../cloudflare/src/agent/loop.ts)在 DSH 的 `agent/request-finish` 钩子里按失败结束原因申请原步骤重试一次，保留本轮提问、附件、已执行的工具调用和结果，移除失败回复。重试按新历史重算可用输出额度，旧用量只计入本轮消耗。轨迹区分超限请求、应急压缩和后续请求。没有可压缩历史、压缩失败、取消或再次超限时不再重试。失败不写消息、不提交摘要边界。见[流式和非流式回归](../../cloudflare/test/ai-chat.test.mjs)与[工具结果复用](../../cloudflare/test/chat-tools.test.mjs)。
- 多云未单独设置角色且用户没有戒烟档案时，[角色扩展](../../cloudflare/src/aiChatRoles.ts)会核对当前问题和当天会话中的用户原话。用户未主动提及时，生成摘要和回复都要过滤助手先前主动给出的戒烟建议，包括旧摘要中的相关句子。聊天原文保持不变。

### 上下文占比和每轮用量

- [DSH 循环](../../cloudflare/src/agent/loop.ts)优先使用最后一步的实际用量。模型未报告时，用 DSH 估算最终输入和回答，标记为估算。工具返回后用上一步的用量加工具结果估算。草稿、生成中的内容、失败和停止的回复不改变已保存的数值。
- [输入栏](../../web/src/ChatUsage.tsx)只取当前会话最后一条已保存回复的上下文 Token 数，除以当前所选模型的窗口大小再乘 100。新会话从 0 开始，估算值标「约」。没有占比时只显示圆环，窄屏也保留这个入口。弹窗首行并排显示首字耗时和均速（tok/s），下方列出本轮 Token 数和上下文。上下文数字用 K、M 缩写，悬停可查看精确值。旧回复仅显示已知数据，完全没有数据时隐藏入口。
- [共享模型窗口](../../shared/chatWindow.mts)供[供应商设置](../../web/src/LlmProvidersPanel.tsx)、聊天占比、扩展详情和[模型请求](../../cloudflare/src/chatModel.ts)使用。优先读取已保存的 `contextWindow`，缺失时按官方地址与模型 ID [匹配 DSH 适配器目录及预设资料](../../cloudflare/src/modelWindows.ts)。[Anthropic 预设](../../web/src/llmProviders.ts)直接使用 Pi 中仍在服务的型号和窗口，更新预设不修改已保存的模型。目录值标为「参考」，不回写配置。相同模型 ID 的自定义代理独立处理。聊天页不再临时请求模型列表。
- 用户在供应商设置中[拉取模型并保存](../../cloudflare/src/llm.ts)后，各入口同步使用报告值。手动拉取和测试连通均保留供应商单次响应中全部有效的模型，按 ID 去重。保存供应商的请求体上限为 1 MiB。[DeepSeek](https://api-docs.deepseek.com/api/list-models) 的 `context_window`、[Mistral](https://docs.mistral.ai/api/endpoint/models) 的 `max_context_length` 和 OpenRouter 的 `context_length` 表示窗口。[Gemini](https://ai.google.dev/api/models) 的 `inputTokenLimit` 单独约束最大输入，只有该值时不计算完整窗口占比。
- [本轮用量](../../cloudflare/src/chatUsage.ts)累加本次发送中压缩历史、调用工具前后和最终回复的模型用量。官方标题生成器的辅助请求由 DSH 写入 `session/title-llm-request`，不计入回复下方的本轮用量。聊天和[辅助请求](../../cloudflare/src/chatAuxiliary.ts)使用官方 Pi-AI 适配器的统计，统一 OpenAI 和 Anthropic 的输入、缓存读取、缓存写入及输出，避免重复计算缓存和推理 Token。即使 DSH 拒绝截断的摘要，也会计入供应商已上报的用量。只有部分请求上报时标「≥」，缺失时省略对应数字。点击回复下方的 Token 数或耗时可查看明细及总耗时。估算值只用于上下文。
- [计时](../../cloudflare/src/aiChat.ts)从 Worker 开始处理本轮发送算起。流式回复首次收到非空白的可见文本时记录 `timing.firstTextMs`，忽略推理片段和工具参数。生成完成时记录 `timing.elapsedMs`，包含等待、历史摘要和工具调用。均速为本轮上报的输出 Token 总数除以总秒数。用量不完整、没有计时或总耗时为零时不显示均速。非流式回复不记录首字耗时。
- [迁移 0041](../../cloudflare/migrations/0041_ai_chat_usage.sql)为消息增加可空的 `usage_json`。成功回复与用量在同一批次写入，发送结果、会话详情和[多云当天记录](../../cloudflare/src/mascotConversation.ts)共用 `AiChatMessage.usage`。旧消息、用户消息和主动开场白没有这个字段。

## 对话问题导航

普通聊天和多云对话共用[问题导航](../../web/src/ChatTurnNavigator.tsx)。参照 [ZCode 4.2.0 的导航设计](https://github.com/zai-org/ZCode/blob/82a618d43999f50b22115cfba5d602ec2c6b9e8b/docs/ui/conversation-turn-navigator.md)，对话区宽度达到 800px 且有至少两条用户消息时，左侧显示等距横线。打开轨迹或离开对话会卸载导航。长列表用 TanStack Virtual 只挂载可见区域及附近的按钮。

[问题与预览](../../web/src/chatQuestions.ts)从聊天页已经展示的消息按顺序生成，每条用户消息对应一个落点。悬停或键盘聚焦时显示问题和紧接着的助手正文，各取前两段、最多 220 字符，分别显示两行和三行。生成中的预览与正文分别订阅[回复流](../../web/src/chatStream.ts)，关闭时只移除预览订阅。保存后沿用服务端正文，失败或取消时跟随消息列表撤下。预览不包含思考、轨迹和附件内容，也不额外请求模型。

正文滚动或高度变化时，从用户消息锚点中找出最靠近视口顶部的可见问题。没有可见问题时高亮上一个问题。点击横线调用 `MessageScroller.scrollToMessage`。屏外消息先滚入渲染范围，等浏览器测出实际高度后再对齐。开启「减少动态效果」时立即定位。

## 最近对话

普通聊天的标题由[官方标题服务](../../cloudflare/src/runtimePlugins.ts)生成。`SessionTitleService` 可选插件同时挂载 `@deepseek-ai/dsh-session-title` 和 `@deepseek-ai/dsh-session-title-all-prompts-llm`：每条新的用户文本消息后，官方 `all-prompts` 提供方通过 `ctx.llm` 发起一次辅助请求，输入为截至当前的全部用户消息（JSON 数组；已有提供方标题时改为 `{ currentTitle, messages }`），并要求模型在主题未变时逐字保留标题、仅在主要话题或任务实质变化时更新。请求使用 `AuxiliaryModel` 的 `session-title` 槽位：优先使用模型分配中单独设置的标题模型，其次全局默认模型，两者都未设置时跟随当前会话模型；默认使用所选模型支持的最低思考强度。标题请求上限由插件配置固定为 `maxInputBytes: 4096`、`maxOutputTokens: 64`、`timeoutMs: 8000`，目标为 5 个词或 10 个 CJK 字符；标题服务将标题限制在 120 字节内。标题请求不进入主对话历史，也不重跑主回复。成功后的 `session/title`（来源 `provider`）由[标题同步](../../cloudflare/src/chatSessionTitle.ts)更新到 D1 的 `ai_chat_sessions.title`。自动生成失败（输入超限、模型不可用、超时或返回空白）时保留旧标题，下一次用户消息会再次尝试。初始回退标题仍来自消息首句，只写入 DSH 日志，不覆盖 D1 的首句标题。普通后台聊天在提交本轮消息后等待本次标题生成完成（`settleTitle`）再保存回执和通知页面；直接 HTTP 流的普通聊天没有 DSH 会话，仍用首句标题。定时聊天沿用任务名，多云对话沿用原有规则。手动改名通过 `PATCH /api/chat/sessions/:id` 更新 D1 后同步到 DSH 的 `sessionTitle.rename`，写入来源为 `user` 的 `session/title` 事件并钉住标题，之后的新用户消息不再自动修改。标题和压缩等辅助请求不会进入主 Agent 循环的 `llm/stream` 或请求钩子，只有普通会话请求由四格计划接管。见[标题生成测试](../../cloudflare/test/chat-title.test.mjs)。

[聊天页](../../web/src/AiChatPage.tsx)侧栏顶部固定「新聊天」和「助手」。「新聊天」使用[侧栏顶部按钮](README.md#侧栏顶部按钮)，发送请求待处理或正在保存时禁用。下方的「更多」、「最近」和会话列表一起滚动。「最近」使用[共用折叠区](README.md#共用的折叠区和下拉框)，默认展开。收起列表保留会话和草稿。[行内操作](../../web/src/ChatHistoryActions.tsx)提供图钉和「⋯」菜单，两个入口共用置顶操作。菜单里的重命名和删除沿用行内编辑和二次确认。

[会话状态](../../web/src/useChatSessions.ts)按 ID 给当前对话和侧栏提供同一份会话信息。页面的详情只保存 ID 和消息。[后台任务](../../web/src/useChatRuns.ts)提供生成和未读状态。任务带回的会话信息仅在历史里没有对应会话或更新时间更晚时优先显示。单独置顶不改变更新时间，迟到的任务列表仍能补齐未读标记，同时保留已保存的置顶状态。刷新任务列表期间收到的已读、删除和生成状态变化会应用到返回的列表，其他未读会话仍会显示。见[会话状态测试](../../web/test/chat-send-status.test.mjs)。

「最近」标题行由[历史搜索标题](../../web/src/ChatHistoryHeading.tsx)渲染，采用和 DSH 会话搜索一致的展开方式：收起时「最近」折叠按钮在左，右侧放大镜按钮占 28px；点击后「最近」标题淡出并让出宽度，搜索框在 180ms 内展开占满标题行，同时聚焦输入框，输入框淡入。样式见[聊天布局](../../web/src/ai-chat.css)，系统开启「减少动态效果」时直接切换。清除按钮或 Esc 会清空关键词、收起搜索并把焦点还给放大镜按钮；关键词为空时点击搜索框以外会直接收起，关键词非空时点击外部不收起。搜索框从收起的列表打开时，会同时展开会话列表；点「新聊天」清空关键词并收起搜索。

搜索框按标题或消息正文搜索当前账号已保存的普通聊天。输入去除首尾空白后最多 80 个字符，停止输入 180 毫秒后请求 `GET /api/chat/sessions?space=chat&q=…`。服务端在原有空间过滤、分支排除、排序和 100 条游标分页内按字面匹配标题和任一消息正文，不区分英文大小写，`%` 和 `_` 不作为通配符。正文命中时，用最早命中消息生成 `match` 片段：折叠连续空白，从命中位置前最多 8 个码点起取最多 56 个码点，截断处补「…」；只有标题命中时不返回片段。超过 80 个字符返回 400。见[接口测试](../../cloudflare/test/ai-chat.test.mjs)。

[useChatHistory](../../web/src/useChatHistory.ts) 在搜索词变化时丢弃旧结果并按新词重建，忽略过期响应和旧搜索词的翻页结果，输入未稳定时侧栏只显示搜索提示。搜索结果的「加载更早的对话」携带相同 `q` 与游标继续翻页。刷新会重建当前搜索结果，本地保存只更新已显示的匹配，删除会同时移出结果。搜索只筛选侧栏，不切换当前打开的会话。见[历史搜索测试](../../web/test/chat-history-search.test.mjs)。

[聊天侧栏](../../web/src/ChatSidebar.tsx)分别显示选中和悬停底色。鼠标在「助手」、助手子页、「更多」和最近会话之间移动时，较浅的悬停底色跟随鼠标滑动，保留当前选中项。标题、图钉和「⋯」属于同一行，正文命中片段显示在标题下方。点击切换后，选中底色滑向新行。连续移动或改选时从当前位置转向。滚动列表会结束过渡。原行或目标行未完整显示，搜索或加载更多改变列表行，或系统开启「减少动态效果」时，直接显示对应状态。

[迁移 0037](../../cloudflare/migrations/0037_ai_chat_session_pinned.sql) 为已有和新建的会话默认关闭置顶。[会话接口](../../cloudflare/src/aiChat.ts)的 `updateAiChatSession` 通过 `PATCH /api/chat/sessions/:id` 接受布尔值 `pinned`，单独切换置顶时保留更新时间。`listAiChatSessions` 按空间分页，置顶状态、更新时间与行号都按降序排列，游标包含这三个值。[useChatHistory](../../web/src/useChatHistory.ts) 按 ID 保存会话信息，单独记录当前结果中的 ID 与命中片段。分页和刷新保留请求期间已保存或删除的会话状态，其他结果照常合并，按置顶状态和更新时间排序。见[历史搜索测试](../../web/test/chat-history-search.test.mjs)。

## DSH 循环与扩展

官方 DSH AgentLoop 负责生成。普通聊天由[业务插件](../../cloudflare/src/chatSessions/business.ts)将[模型监听器](../../cloudflare/src/agent/loop.ts)装到持久 Agent 的作用域，首次入队后由 AgentLoop 驱动整段对话。直接发送、多云和定时聊天通过[同一插件装配](../../cloudflare/src/agent/runtime.ts)创建内存会话，结束后释放，不额外写入 DSH 会话列表。两者均由上游调度模型、工具、取消与重试。旧发送接口和定时任务也进入 [聊天宿主](../../cloudflare/src/chatHost.ts)，与后台发送共享请求 ID 和已有会话的排他检查。多云对话和看板开场按北京时间当天的实际会话互斥，包括未指定会话或传入昨日会话的请求。同步流持锁到生成结束，提前返回首个增量时不释放。消息、工具、计量和摘要使用 DSH。业务代码和测试没有直接依赖 Pi 包。官方 `dsh-llm-pi-ai` 适配器仍通过 Pi 访问多供应商模型。

DSH 的 [llm-retry 插件](../../cloudflare/src/agent/runtime.ts)固定挂载在所有 AgentLoop 实例上，执行各供应商路由的 `retryPolicy`。四格计划没有单独配置路由策略，使用适配器的普通模式：对 `RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`、`EMPTY_RESPONSE`、`INVALID_TOOL_ARGUMENTS` 最多重试 5 次，按 500 毫秒到 10 秒的指数退避并加入 10% 抖动；供应商返回有效 `Retry-After` 时按其等待。每次重试先向会话写入 `llm/retry`，等待后再写入 `llm/retry-started`，然后在原步骤重发模型请求，不重复用户消息、已完成的工具调用和工具结果；失败尝试的用量仍计入本轮消耗。四格计划的[模型监听器](../../cloudflare/src/agent/loop.ts)优先处理上下文超限的应急压缩重试和供应商拒绝工具后的降级重试，其他失败才交给通用重试；业务恢复失败或直接 HTTP 流已经展示过正文时不再重试，避免重复增量。普通聊天由 DSH 的尝试事件保留失败步骤并重置片段，成功回复照常提交到 D1。见[后台生成重试测试](../../cloudflare/test/chat-runs.test.mjs)与[直接流式的重试边界测试](../../cloudflare/test/ai-chat.test.mjs)。

四格计划每次发送时分三步接入业务。

1. [prepareAiChatMessage](../../cloudflare/src/aiChat.ts) 校验会话和[主动开场](../../cloudflare/src/chatOpening.ts)，选择角色与模型，提供准备请求、提交结果和记录失败的函数。普通聊天由插件调用这些函数。直接发送和定时任务用同一套准备与提交逻辑，通过 `sendAiChatMessage` 等待临时 Agent 返回。
2. [chatExtensions](../../cloudflare/src/chatExtensions.ts) 按场景选择本轮的身份、角色、性格、开场、日记、技能、内置工具和 MCP。[openExtensions](../../cloudflare/src/agent/extensions.ts) 并行准备本地扩展，成功后才进入 `connect` 阶段连接 MCP。发现同名工具时终止本轮。每条退出路径都会清理已取得的资源。
3. [prepareChatAgent](../../cloudflare/src/chatAgent.ts) 为工具预留空间，再根据实际历史选择能放入请求的工具。[上下文预算](../../cloudflare/src/agent/context.ts)优先保留本轮问题与必要指令，用剩余空间依次容纳摘要和日记。每批工具返回后重新估算，空间不足时先缩短可选内容，再移除最早的完整对话。问题、指令和工具结果仍然超限时返回错误，保留用户原文。[模型适配](../../cloudflare/src/chatModel.ts) 负责模型限制、思考强度、摘要请求和[供应商流](../../cloudflare/src/chatStreams.ts)。仅当本轮没有依赖工具读取的新文件、供应商首次请求明确拒绝工具，且尚未输出或调用工具时，才去掉工具及其说明重试一次。

新增能力时，在对应业务模块实现 `ExtensionSource`，再在 `chatExtensions` 中按需加入。参考[扩展和工具测试](../../cloudflare/test/agent.test.mjs)中的 `scriptedModel` 与 `withExtensions`。在根目录执行 `pnpm --dir cloudflare exec vitest run test/agent.test.mjs` 可用模拟流验证单轮指令、会话历史、工具调度与取消，无需密钥。

扩展按需返回 `system`、`context`、`transformHistory`、`tools`、`toolPrompt` 或 `close`。`system` 是必要指令，`context` 的 `text` 会按剩余空间裁剪，再用 JSON 引用并附上 `instruction`。`transformHistory` 接收和返回 `{ history, summary }`，同时用于压缩和生成回复。只有该来源至少一个工具进入请求时才附带一次对应说明。溢出重试固定首次准入的工具集合，根据这个集合重算提示和历史预算。把记录读取放在工具的 `execute` 里，避免注册时就读取数据。

普通聊天和技能执行优先使用供应商声明的 `maxOutputTokens`，缺失时从[DSH 适配器的同源模型目录](../../cloudflare/src/modelWindows.ts)读取 `maxTokens`。两者都未知时才采用保守预算。主请求给回复预留的输入空间最多为压缩预留量，避免大输出上限挤掉历史。[每次模型调用](../../cloudflare/src/agent/loop.ts)都按当前上下文和 4,096 Token 余量缩减输出，工具返回后重新计算，轨迹记录最终请求值。窗口不超过 4,096 Token 时，固定安全余量会占满窗口，沿用小窗口四分之一的预留量。思考、脚本和回答共享本次输出额度。参见[模型上限测试](../../cloudflare/test/ai-chat.test.mjs)与[工具多轮测试](../../cloudflare/test/skill-execution.test.mjs)。

[工具注册](../../cloudflare/src/agent/tools.ts)将本轮通过权限及预算检查的工具按 Agent 作用域注册到 DSH。官方 ToolsService 调度批次、处理取消和按调用顺序写入结果。批次包含串行工具时整批串行。DSH 直接执行所注册工具的回调。执行前由 `@cfworker/json-schema` 校验参数，支持文件名正则、长度和数组去重；校验失败和参数 JSON 解析失败抛出 DSH 的 `ToolArgsError`（`INVALID_ARGS`），向模型列出所有违规字段的路径和失败约束，`tool/result` 事件中的错误名和错误码同时记入轨迹。参数有效后执行重复调用检查，并记录进度、错误和耗时。工具结果的完整内容只在当前请求链中参与下一步推理。每条消息的串行、并行调用均不设固定总次数。未知工具和参数校验失败在 DSH 结果事件中按工具名和参数计数，同一步的相同错误只算一次。第三次重复时，只有整批调用都要求停止才结束本轮。有工具时，[供应商流](../../cloudflare/src/chatStreams.ts)保持 `toolChoice: "auto"`。[模型请求](../../cloudflare/src/chatModel.ts)和工具执行共用用户取消信号。工具轮默认限时 45 秒，提供 `run_skill` 时为模型编写脚本、运行和修正多种文件合计预留 8 分钟，单次容器仍限 90 秒。达到输出上限且未生成正文时，提示降低思考强度或拆分请求。[网页](../../web/src/api.ts)在普通聊天中按[沙盒时限](../../shared/contracts.ts)额外预留 10 秒给保存，多云维持 55 秒。各工具的权限和写入限制独立生效。

[Watchdog](../../cloudflare/src/agent/tools.ts) 在工具执行前按工具名和已校验参数去重。对象键递归排序，数组顺序保留。同批并行和溢出恢复共用本轮记录。同批相同调用只执行一次。后续步骤允许失败重试，read_plans、read_history、read_quit_summary 还可复查成功结果。复查内容完全相同则提示沿用上次结果，有变化则返回新内容。相同调用累计最多执行两次。下一条用户消息清空去重记录。

首次跨批拦截会提醒模型沿用已有结果或调整参数。同一请求再次被拦截时，`beforeToolCall` 返回 `terminate` 标记。`checkResult` 要求所有结果都有该标记才停止。混合批次中的新请求照常执行。因重复而终止时返回错误，不把开场白当成最终回复保存。见[并行与混合批次](../../cloudflare/test/agent.test.mjs)、[连续读取附件](../../cloudflare/test/chat-attachments.test.mjs)和[重复调用与落库](../../cloudflare/test/chat-tools.test.mjs)。

## 聊天页插件

[聊天插件宿主](../../web/src/chatPlugins/host.tsx)使用 Cordis 4.3.0 和 DSH 0.4.0-rc.2 的 SlotRegistry、插槽渲染器、Store 与会话渲染函数。DSH 的预构建浏览器入口依赖其模块加载器。[Vite](../../web/vite.config.ts) 和 [TypeScript](../../web/tsconfig.json) 将同一个插槽入口指向 npm 包内的原始源码，保留上游的插槽校验、排序、订阅和释放逻辑。开发时显式预构建 `use-sync-external-store/shim/with-selector`，供渲染器按名称导入。升级后在开发服务和生产构建中分别打开带文件的会话，检查顶栏按钮、文件面板、会话切换及窄屏布局。

[ChatPlugins](../../web/src/chatPlugins/ChatPlugins.tsx) 在普通聊天页挂载时创建一个 Cordis 上下文，按内置插件列表注册。每次打开会话创建独立的子上下文并绑定会话 Store。切换时释放上一会话的绑定，离开聊天页时释放宿主。新聊天沿用 [useDock](../../web/src/chatDock/dock.ts) 的空字符串键，在内存中保留摘要和文档面板。聊天页把 `started` 传入会话插槽：发送第一条消息前为 `false`，摘要和文档的顶栏入口不渲染；首条消息受理后为 `true`。此时不订阅会话，也不请求摘要或文档。摘要入口在加载完成且内容为空时隐藏。切换会话等待详情时和离开普通聊天后，传入 `undefined` 隐藏会话插槽。

新插件在列表注册后，通过 `ctx.slots.register` 向 `chat.toolbar`、`chat.panels` 和 `chat.summary` 贡献顶栏控件、面板和摘要分组，从插槽参数读取会话 ID 和消息。摘要可见、控制器就绪且会话已入列时，插件还可读取 [sessionBinding](#dsh-session-controller-客户端)。[面板插件](../../web/src/chatDock/plugin.tsx)在 `chat.panels` 挂载 DockKit，向会话级 `chat.tab` 分发当前标签。摘要、侧聊和[文件插件](../../web/src/chatFiles/plugin.ts)各自处理 guide、side 和 artifact。文件插件同时注册资源提供者。顶栏通过 React Portal 显示会话摘要入口。这里沿用四格计划的页面和数据来源，不加载 DSH 的应用外壳或远程插件。见[插件生命周期测试](../../web/test/chat-plugins.test.mjs)。

### DockKit 与会话摘要

普通聊天通过 [DockKit 面板](../../web/src/chatDock/Panel.tsx) 和[会话布局](../../web/src/chatDock/dock.ts)直接使用官方 0.4.0-rc.2 的 DockLayout、SidebarRight Store、canCloseTab、布局校验和持久化模块。沿用 [DeepSeek 许可](../../web/public/deepseek-trajectory-LICENSE.txt)，随包保留 [Cordis 许可](../../web/public/cordis-LICENSE.txt)。摘要使用 guide 页，由摘要入口打开；文档目录是面板的首页，顶栏开关和拆分打开它，目录只保留创作入口，本会话文档列表在摘要的「文档」分组中；目录本身不显示标签页（内部以隐藏标签的 `docs` 页承载，从目录创建文档时替换它，从摘要打开文档时新增文档标签），摘要不会自动出现。打开文档或摘要后才显示标签栏的「＋」，用于回到文档目录；目录正在显示时隐藏「＋」。文档、文件和侧聊各有独立标签。[面板样式](../../web/src/chatDock/dock.css)在桌面并排布局下让面板占聊天主区域宽度的 52%，与左侧聊天列以 1px 分隔线相接。右栏顶条与聊天顶栏等高，按「标签动作（`chat.tab.actions`）→ 分栏 → 放大 → 收起」排列，分栏与放大、收起一起靠右，为聊天顶栏的摘要和侧边栏开关各预留一个按钮和 9px 间距；动作插槽按右上停靠面板当前标签渲染，文件标签通过它放置「编辑」和「下载」，编辑时显示「保存」和「取消」，内容区不再占用单独操作行。标签栏、边框和选中标签沿用当前主题变量。切换标签、只剩摘要时保留相同尺寸。停靠标签固定等宽 130px，标题单行省略；悬停时通过[共用悬停提示](README.md#悬停提示)显示完整标题（[标签标题](../../web/src/chatDock/TabLabel.tsx)）。全屏和窄屏下，面板覆盖聊天区，标签栏高 44px，保留面板自己的收起按钮。

[聊天页](../../web/src/AiChatPage.tsx)始终把工具栏挂在聊天顶栏右端。展开面板时隐藏「对话」「轨迹」。桌面并排布局开合时，聊天列和面板宽度同步过渡 220 毫秒。收起开始时立即恢复完整顶栏，面板顶条向右移开，逐渐露出原位的视图标签。收起中的面板不可交互，没有浮窗时在动画结束后卸载。开启「减少动态效果」时直接切换。见[顶栏开合测试](../../web/test/chat-dock-tabs.test.mjs)。

文档标签始终预留菜单位置，选中时显示按钮。右键菜单中的关闭标签页、移到浮窗、撤销布局和重做布局沿用同一行样式，禁用项降低不透明度。按会话保存停靠、展开、当前标签、分栏和浮窗，支持撤销和重做。窄屏覆盖聊天区域，收起面板保留会话。Office 文件编辑期间保留编辑器挂载，限制关闭、切换文件，以及从顶部助手、面包屑、角色和供应商入口离开。聊天结果不再触发计划总览的视图切换或语录刷新，放大、折叠和换语录需在页面上手动完成。上游桌面外壳要求本地目录、快捷键和指南页，四格计划提供自己的页面内容、样式变量和中文标签。[组件入口](../../web/src/chatDock/primitives.ts)直接导出随包源码，避免无关的桌面终端和高亮器进入聊天包。

[摘要插件](../../web/src/chatDock/Summary.tsx)在 DockKit 面板收起时用会话侧栏卡片展示摘要，沿用 DSH SessionPanel 的布局：对话区宽于 1280px 时卡片（300–360px 宽）停在聊天区右上角，滚动条留在聊天区右缘，正文列和输入框自动让出右侧空间；更窄时改为覆盖在聊天区上的浮层，点外部或按 Esc 关闭，点击顶栏入口重新收起或打开。打开来源附件时，预览内的缩放、翻页及关闭操作保留摘要，Esc 先关闭预览。展开和收起时卡片从右侧滑入滑出，正文列与输入框同步过渡；减少动态效果时立即切换。轨迹视图里顶栏入口置灰，回到对话后恢复。摘要加载完成且没有任何可显示内容时隐藏顶栏入口并收起已打开的卡片，内容出现后入口恢复；摘要插槽未渲染出内容时也不显示空卡片外框。卡片标题只在侧栏中渲染。面板展开时，顶栏入口切到已有摘要或收起当前摘要，浮窗已显示摘要时将它置前。文件浮窗仍打开时，DockKit 会保留已收起的摘要标签。侧栏和分栏显示共用同一会话的摘要分页与附件原件请求，关闭最后一个摘要或切换会话时取消未完成的请求。首次打开先展示最新页，再串行补齐历史。同一会话重开时复用已完整读取的结果。浏览器标签页恢复可见时，已打开的摘要立即刷新，收起的摘要延至下次打开时刷新，覆盖其他标签页已读的失败任务。新回复、活动或失败任务 ID 变化（含其他标签页同步的中断记录）、手动重试时，从最新页读取到上次缓存的最后一轮，替换重叠页并保留更早的历史。分页用所有轮次 ID 作锚点，包含没有轨迹的旧回复。仅在附件路径变化或原件请求失败后重新查询原件。失败和取消的结果不进入缓存。通过已有 SessionBinding 读取活动状态，用客户端请求 ID 定位和取消任务。打开时按轨迹游标读取 `GET /api/chat/sessions/:id/overview`，每页最多 12 轮。[服务端和实时帧](../../shared/chatOverview.ts)共用投影，只返回任务名、状态、工具进度、来源和已提交的新建记录。文件列表来自同会话 D1 交付表；会话文档列表来自 `GET /api/chat/sessions/:id/docs`，按 revision 与本地新建、改名或自动保存的结果合并，显示在「文档」分组，点击后在右栏打开对应文档标签。来源中的图片附件只显示缩略图，不显示文件名和「查看图片」说明。摘要不调用模型，不加载文件正文或完整思考。来源只记录成功读取的附件、业务查询和可识别的网页工具输出，未记录的外部资料无法反推。沙盒执行成功后记录 webUrl 和实际读取的历史交付文件 ID，排除临时文件。MCP 结构化检索结果同时检查顶层和 `results`、`data` 数组，只提取标题和网址。相同网址去除片段后去重，后续结果或其他轮次提供的标题可替换占位域名，已有标题保留。点定位图标打开对应消息或[轨迹](../../web/src/trajectory/TrajectoryView.tsx)。定位消息时，[滚动定位](../../web/src/chatLocate.ts)先测量路径上被 `content-visibility` 省略的消息高度并保持起始视口不动，再缓动滚动到目标，落点短暂高亮；滚动中用户操作即停止，开启「减少动态效果」时直接定位。窄屏浮层中点击定位后收起卡片，避免遮住落点。本页尚未加载其他标签页已读的消息时，摘要中的交付文件和业务变更可定位到对应轨迹。已打开的轨迹中缺少目标轮次时，先重读一次最新页，再按需向前翻页。

[业务变更](../../web/src/chatDock/aggregate.ts)仅收录已应用草案，以及与任务和标签 INSERT 在同一 D1 批次中提交的创建记录。复用同名标签、未确认、取消或失败都不算新建。旧轨迹没有创建记录时不推测成功。多云定时日记独立执行，没有普通会话归属。

[布局测试](../../web/test/chat-dock.test.mjs)覆盖恢复、会话隔离和撤销。[面板开合测试](../../web/test/chat-dock-tabs.test.mjs)覆盖展开收起、收起缓动期间保留面板、工具栏切换和标签标题的完整内容提示。[摘要测试](../../web/test/chat-summary.test.mjs)与[看板测试](../../cloudflare/test/board-tools.test.mjs)覆盖来源、版本、已应用草案和同名标签。用隔离浏览器核对桌面与移动主题、固定、刷新、收起、版本与原件只读、切页关页后重开任务。

### 聊天文件存储

[文件存储](../../cloudflare/src/chatFiles.ts)通过 Worker 的 `FILES` 绑定访问私有 R2。每个新对象使用分类前缀和随机 ID。下载与预览沿用原有的登录、会话和路径校验，前端不接收对象键或桶凭据。新建和保存只在写入 R2 成功后提交 D1 元数据。文档编辑使用新对象并把旧对象保留为历史版本；Office 保存只覆盖当前文件，旧对象进入回收队列，不再保留历史版本。

[0073 迁移](../../cloudflare/migrations/0073_chat_files_r2.sql)保留旧文件，尚未迁移的记录仍可读。每五分钟后台按表分批上传并逐字节读回校验，成功后再替换对应旧字段。新记录的旧正文列仅保留满足非空约束的空值。原件和 DSH 变体由账号宿主迁移，旧分块同样在校验通过后释放。

上传前先登记待回收键，记录成功发布后在事务内取消回收。冲突或提交失败留下的对象在 24 小时后进入清理范围。删除会话或裁剪版本时，触发器将失去引用的对象加入队列，后台批量删除，失败保留队列供下次重试。参见[升级与回收测试](../../cloudflare/test/chat-files-r2.test.mjs)和[部署说明](../CLOUDFLARE.md#聊天文件存储)。

### 会话文档

[聊天页](../../web/src/AiChatPage.tsx)在普通聊天发送第一条消息后显示顶栏文档入口。新聊天打开目录时提示先发送第一条消息，取得会话 ID 后才可创建文档。[文档插件](../../web/src/chatDocs/plugin.tsx)向已有的 `chat.toolbar` 和 `chat.tab` 插槽注册会话目录和文档。顶栏开关在面板展开时切换为收起图标，点击同一按钮即可收起。DockKit 的加号打开目录；目录只负责新建空白文档，选择已有文档改在摘要的「文档」分组中打开。目录新建与摘要打开文档共用[文档编辑器](../../web/src/chatDocs/Document.tsx)，原聊天消息、文件预览和 Office 回写各自独立。

- **复用源码**　[Open Agent Artifacts v0.8.0](https://github.com/kadaliao/open-agent-artifacts/tree/v0.8.0/packages/editor)提供 OadEditor、OadTitle、CommentsPanel、斜杠命令及评论锚点。正文由 Tiptap 和 Yjs 驱动，[Markdown 转换](../../web/src/chatDocs/markdown.ts)直接加载同版本的 Rust WASM。[Open Artifacts a89357a](https://github.com/open-artifacts-ai/open-artifacts/tree/a89357a11cabaf4974f0bd67b1f3d45514dc0b8b/apps/dashboard/src/viewer/doc)的 DocBottomBar、DocModeSwitcher 和建议插件适配到本项目的菜单、听写和模型接口。两套上游的[编辑器许可](../../web/public/open-agent-artifacts-LICENSE.txt)和[交互源码许可](../../web/public/open-artifacts-LICENSE.txt)随静态资源分发。
- **保存和恢复**　[契约](../../shared/chatDocs.ts)与[路由](../../cloudflare/src/routes/chatDocs.ts)以 `/api/chat/sessions/:sessionId/docs` 为前缀。先验证当前账号的普通聊天，再验证文档归属。[三张文档表](../../cloudflare/migrations/0072_chat_docs.sql)记录归属、版本、标题和对象键。快照和图片存放在私有 R2。列表不带正文，正文为至多 1 MiB 的 Yjs 快照。图片走原有[附件转换](../../web/src/chatFileImport.ts)及[图片响应](../../cloudflare/src/chatAttachments.ts)，单独保存，历史版本共用。删除会话级联清理。没有公开读写链接或跨账号协作。
- **编辑状态**　[文档存储](../../web/src/chatDocs/store.ts)按文档网址复用打开中的实例。同一文档分栏共用写队列。目录按版本合并，保留本地正在改写的同版本标题。标题用 Y.Text，输入受接口的 200 个 UTF-16 码元上限约束，超出时提示。首个正文用名为 `default` 的 XmlFragment，其他分页各用独立字段。普通编辑停止 750 毫秒后提交，收起、卸载、切到后台或按保存快捷键会触发写入。PUT 带上一次读取的 revision，成功后 D1 触发器保留最近 20 个旧版本。恢复会写成新版本。保存失败时当前页保留内存草稿，刷新前提醒。遇到 409 可另存副本，先读取服务器新版，成功创建副本后再替换当前内容。恢复或另存期间所有分栏只读，关闭后立即重开会等待这次写入完成。
- **询问和改写**　[底栏](../../web/src/chatDocs/BottomBar.tsx)调用[选区与预览逻辑](../../web/src/chatDocs/ask.ts)，有选区时只发送选中文字及前后各至多 4,000 个字符，没有选区时发送当前分页。空白页按起草处理，空表格仍属正文。修改范围内有待审建议，或选区含图片等非文字对象时，提示重新选择。[Worker](../../cloudflare/src/chatDocEdit.ts)使用会话模型和独立编辑指令，按估算的剩余上下文限制输出，拒绝被截断的回复，不追加聊天消息。前端不接受空白改写，预览期间正文发生变化需重新选择。
- **修订和评论**　导入 Markdown 时为缺少编号的修订补齐编号，保证可以接受或拒绝。[建议模式](../../web/src/chatDocs/reviewSuggestions.ts)跟踪行内文字，向助手提建议需要同段选区。新增表格、图片、段落结构时切回编辑模式。[评论面板](../../web/src/chatDocs/Review.tsx)按分页保存线程，连续 @ 助手按顺序处理，只追加回复。等待时评论被改写、删除或所选原文发生变化，不追加过期回答。查看模式隐藏待审标记与评论。
- **导出**　[分享菜单](../../web/src/chatDocs/Share.tsx)用上游 original 合并各分页的已确认正文，省略评论与待审修订。下载、复制和系统分享使用同一份内嵌上传图片的 Markdown。HTML 也内嵌上传图片。纯文本保留硬换行、公式和图片说明。Word 通过按需加载的 [markdown-docx](../../web/public/markdown-docx-LICENSE.txt) 导出，支持范围取决于 Markdown 能表达的内容和图片能否访问。上传图片读取失败时中止 Word 导出，避免用内部地址代替图片。PDF 走浏览器打印。系统分享取决于浏览器支持。

用 `pnpm --dir web exec vitest run test/chat-docs` 验证[新建、分页、保存冲突](../../web/test/chat-docs.test.mjs)、[选区和撤销](../../web/test/chat-docs-bottom.test.mjs)、[评论和修订](../../web/test/chat-docs-review.test.mjs)、[复制和文件导出](../../web/test/chat-docs-export.test.mjs)。执行 `pnpm --dir cloudflare run pretest` 后用 `pnpm --dir cloudflare exec vitest run test/chat-docs.test.mjs` 验证[迁移、隔离、图片、模型和版本](../../cloudflare/test/chat-docs.test.mjs)。浏览器检查桌面和手机的右栏、空文档、中文输入、评论、改写预览、关闭后重开及导出的文件。

### 会话作品

聊天右栏的「＋」打开同一个目录。目录顶部先列出本会话聊天生成的输出文件，分组标题为「输出」：按消息和生成顺序倒序取 docx、xlsx、pptx、pdf，同名文件只保留最新版本，点击后用现有文件标签打开，与摘要中的「输出内容」一致。其下的「创作新内容」在面板中水平居中，文档、设计、幻灯片和电子表格四格共用 2×2 网格：图标为 28px 的浅色圆角方块，标签左对齐，标题、网格和说明沿同一列对齐；底部说明为「打开文件、Artifact 或页面，即可在此处查看。」原有文档继续使用 Yjs。设计、幻灯片、电子表格使用[私有 Open Artifacts Host](../OPEN-ARTIFACTS-HOST.md)，源文件、编辑器、历史、素材和同步由上游维护；未配置或未登录时三格仍显示，点击后提示服务尚未配置或提供 Host 登录入口。作品列表、创建、归档和聊天页其他操作失败使用[浮动提示](../../web/src/components/ui/toast.tsx)，列表读取失败可在提示中重试；表单校验、页面或面板加载失败、聊天消息失败状态和文档保存冲突保留原位提示。

- [公共入口](../../web/src/chatHostArtifacts/plugin.tsx)按类型注册 DockKit 标签，按作品 ID 区分同类作品。[面板](../../web/src/chatHostArtifacts/HostArtifactFrame.tsx)嵌入完整的同源 Shell，切换摘要等标签时保留挂载。收到 `shell_hello` 会校验来源、窗口、作品 ID 和类型，再同步标题。
- [Worker 代理](../../cloudflare/src/openArtifacts.ts)检查门户登录，通过 [openArtifactsAuth](../../cloudflare/src/openArtifactsAuth.ts)把每个门户用户映射为独立的 Host 身份：转发时写入共享密钥签发的 `x-four-plans-user/email/name` 请求头（Host 的 [four-plans-sso 插件](../../scripts/open-artifacts-sso-plugin.mjs)据此自动创建/登录该用户的 Host 账号），并用 D1 `open_artifacts_users` 中该用户自己的 Host 会话 Cookie 覆盖浏览器带来的 Host Cookie，避免切换门户用户串号（[迁移 0078](../../cloudflare/migrations/0078_open_artifacts_auth.sql)，凭证加密保存）。AI 侧由 Worker 以该用户的 Host 会话在服务端自动批准预注册的 `four-plans-portal` OAuth 客户端，取得该用户的 MCP 令牌并注入 `artifacts` MCP 服务；[聊天扩展](../../cloudflare/src/chatExtensions.ts)和 [mcpTools](../../cloudflare/src/mcpTools.ts)把它转到 Host 内部地址并设置门户 `X-Forwarded-Host`。用户不需要登录 Host 或点击 OAuth 授权页。[Host 启动脚本](../../scripts/open-artifacts-host.mjs)生成本机 SSO 密钥，并自动合并 `four-plans-sso` 插件与门户 OAuth 客户端。[作品路由](../../cloudflare/src/routes/chatHostArtifacts.ts)通过官方导入接口创建新作品，[迁移 0074](../../cloudflare/migrations/0074_chat_host_artifacts.sql)在 D1 记录所属会话、账号、类型、标题和时间。跨会话读取返回 404。
- [归档菜单](../../web/src/chatHostArtifacts/Archives.tsx)触发 Host 导出并保存原始 ZIP 到私有 R2。恢复副本会导入新 ID 并关联当前会话，保留原作。日常编辑不触发归档。
- [聊天扩展](../../cloudflare/src/chatExtensions.ts)给模型提供会话作品索引；普通聊天即使还没有作品也保留 `Artifact` 工具，模型可用 `publish(type_url,title)` 新建设计、幻灯片或电子表格，创建结果解析出作品 ID 后写入 `ai_chat_host_artifacts` 关联当前会话；新聊天首条消息的关联先挂在待写入列表，随会话行在提交时一起落库。消息提交后创作目录重新读取「此会话的作品」。[工具检查](../../cloudflare/src/chatArtifacts/agent/guard.ts)限定可操作的作品、类型、参数和版本条件：允许 read（含类型说明的 `reference/` 文件）、history、带逐文件 if_match 的局部 publish、三种内置类型的新建，以及表格的 call（read/update/batch/refresh）和 check；不开放任意 call、删除、分享或移动。冲突后允许重读该文件，再用新版本重试。
- [Host 接口测试](../../cloudflare/test/chat-host-artifacts.test.mjs)、[Agent 测试](../../cloudflare/test/chat-artifacts-agent.test.mjs)、[目录、输出与多标签](../../web/test/chat-artifacts-design.test.mjs)、[面板生命周期](../../web/test/chat-slides.test.mjs)覆盖身份、隔离、保存冲突、归档与重开。真实 Host 验收见[操作说明](../OPEN-ARTIFACTS-HOST.md)。

### Resources

[宿主](../../web/src/chatPlugins/host.tsx)在安装插槽渲染器后，直接注册 `@deepseek-ai/dsh-client-resources` 随包发布的 `src/client/index.ts`。上游插件提供 `ctx.resources` 和插槽的 `useResource`。同一宿主内，订阅者与 `pin` 按地址共享读取和快照。最后一个持有者释放时，上游取消读取并清空快照。插件卸载时注销协议，重新注册时由上游恢复仍被持有的资源。

[文件资源提供者](../../web/src/chatFiles/resources.ts)处理 `dsh-resource://chat-artifact/<回复 ID>/<编码文件名>`，同时按固定会话 ID 和附件路径识别只读原件。按[交付链接](../../web/src/chatFiles/artifacts.ts)的格式验证地址，读写原有的同源文件接口。Word、Excel、PPT 和 PDF 预览共享这一协议。Word、Excel、PPT 查看器在模块加载时配置各自的 WASM 资源；开发态热更新重新执行模块时，[WASM 来源配置](../../web/src/chatFiles/wasm.ts)忽略已初始化后的重复配置，已有查看器继续使用首次来源。读取文件或加载查看器脚本期间，预览内容区居中显示共用的[四格加载提示](../../web/src/PageLoading.tsx)；无法预览时在内容区居中说明并保留取消编辑入口。保存成功后向当前宿主仍打开的流发布新内容，保存失败保留原值。未保存的编辑状态归[文件面板](../../web/src/chatFiles/ChatFiles.tsx)管理。切换到另一会话时，加载期间卸载旧会话的插件面板并清除编辑状态。同一会话同步任务状态时保留面板。跨标签页的外部修改要再次打开文件才会读取。

[插件测试](../../web/test/chat-plugins.test.mjs)验证两个插槽和一个 pin 只发起一次读取、保存成功与失败、最后释放、非法路径、401 和取消后的迟到响应。手动验证时修改 Excel 单元格，保存后检查预览，切换会话后重新打开并核对下载文件。开发模式下 React StrictMode 可能先取消一次订阅再重新读取。

[迁移 0070](../../cloudflare/migrations/0070_chat_artifact_versions.sql)曾给交付表增加版本表和更新触发器；[0080 迁移](../../cloudflare/migrations/0080_drop_chat_artifact_versions.sql)移除文件版本历史，保存内容改变时直接覆盖当前文件，旧对象进入回收队列，已有版本对象随迁移回收。`/versions` 接口不再提供，下载 ZIP、后续修改和原链接仍使用当前内容。跨回复同名交付在摘要中按时间排列，未覆盖彼此。[交付测试](../../cloudflare/test/skill-execution.test.mjs)覆盖从 0069 带数据升级、字节一致、跨文件拒绝、删除清理和旧版本接口失效。

### DSH 会话存储与投影

[聊天宿主](../../cloudflare/src/chatHost.ts) 按账号在 Durable Object 内按需创建一个 [Cordis 宿主](../../cloudflare/src/chatSessions/host.ts)。宿主挂载 SessionPersistence、持久化 SessionData、SessionStore、SessionProjections、SessionQuery、AgentDefaultModel、AgentRegistry、AgentLoop、llm-retry、Session Controller 和官方 session-checkpoint-policy。普通聊天中，同一会话连续生成的多轮回复共用一个 Agent 和独占写入句柄。官方插件在步骤准备、模型请求和顶层工具执行前刷新事件。

[SQLite 存储](../../cloudflare/src/chatSessions/persistence.ts) 实现 SessionPersistence 接口，复用官方 JSONL 包的 JsonlBackendTracker、JsonlSessionHandle 和会话头校验。Durable Object 负责实例隔离，SQLite 事务代替文件追加和残尾修复。`dsh_sessions` 保存会话头、分支继承长度和下一事件序号，`dsh_events` 按会话 ID 和序号保存事件。同一批事件和序号一并提交。打开写句柄时校验已有日志，SessionData 负责修复未结束的 DSH 轮次。只读打开时修复结果保留在内存。

[回复处理](../../cloudflare/src/chatSessions/reply.ts)在首次生成前打开会话。Agent 空闲后刷新事件并等待 SQLite 持久化。待发队列为空时释放句柄。DSH 释放 Agent 会清空收件箱，因此暂停且仍有待发项时，宿主保留该会话供继续发送或编辑，移除最后一条待发消息或删除会话时释放。删除会话同步清理对应的 DSH 日志。D1 保存正式回复，Durable Object 的 SQLite 保存 DSH 事件。二者分别提交，记录失败不会触发模型重试或再次执行工具。进程异常退出时，DSH 在下次打开时补齐已持久化的未闭合轮次，不会重新发起请求。

#### 原生轮次与事件

[回复处理](../../cloudflare/src/chatSessions/reply.ts)在首次派发前准备附件和[用户消息](../../cloudflare/src/chatSessions/turn.ts)，普通聊天和侧聊的纯文字首发都通过官方 `session/prompt` 入队。带附件的首发用 `agent.followup` 传入已绑定的文件引用。后续消息由 AgentLoop 从收件箱依次领取。宿主仅在整段生成结束时等待 `whenIdle`。所有轮次、步骤、尝试、工具结果和终止事件由上游写入。旧会话继续从 D1 读取完整历史，无需回填 DSH 事件。普通聊天要求打开持久会话。宿主初始化或恢复失败时拒绝受理，保留原队列，避免绕开事件日志重新生成。

- 每个后台请求对应一个 DSH 轮次。官方 `turnBoundary` 投影恢复轮次编号，Controller 入队的 `source.rpcId` 对应后台请求 ID，其余使用用户消息 ID。每次成功的模型调用及其工具批次占一个步骤。模型拒绝工具后去掉工具重试、上下文超限重试和供应商请求失败后的原地重试都在原步骤保留 `assistant/attempt` 或 `llm/retry`、`llm/retry-started`，不会重复写入用户消息。
- [业务插件](../../cloudflare/src/chatSessions/business.ts)在首次入队前通过 Cordis 挂到 `agent.ctx`，连续多轮共享订阅。DSH 按 Agent 作用域分发请求、错误和轮次事件。`session/event` 按会话过滤，在 `user/message` 时确认附件绑定。每轮的[模型监听器](../../cloudflare/src/agent/loop.ts)、工具和 MCP 连接随该轮的 Cordis 插件释放。
- `agent/turn-stopping` 等待 [D1 事务](../../cloudflare/src/aiChat.ts)提交消息、用量、上下文、轨迹和业务变更。写入失败会中止当前循环，保留队列。提交成功后等已在上传的消息入队，再按队首准备最新历史、模型和工具。DSH 在 `agent/pre-step` 之前固定选型和工具，必须提前准备。四格计划不取出消息，也不自行启动下一轮。
- `agent/pre-step` 核对 DSH 领取的输入和业务请求 ID，随后才登记排队消息、通知浏览器接续。准备失败会在 `step/start` 前抛错，由 DSH 退还领取的消息，上一轮的成功记录保持不变。取消或模型错误可能跳过收尾事件。此时在 `whenIdle()` 后按模型错误和停止信号记录失败或中断，不提交正式回复。
- 上游按原生顺序记录收件箱变更、轮次、步骤、用户消息、请求头及上下文。每次 `agent/request` 根据历史、摘要和当前工具结果重新计算有效输入与回复预算。手填的文本模型仅在本轮通过供应商校验后补入活动模型目录，不修改账号配置。
- [模型流](../../cloudflare/src/agent/stream.ts)通过按会话隔离的 `llm/stream` 调用官方下游分发。适配器返回的流原样交给会话，原始 SDK 事件用于当前轮的轨迹、用量与工具执行。原生 AssistantStreamAttempt 负责实时发布、持久化、取消后的前缀和未完成调用恢复。轨迹直接接收模型增量和定稿、DSH `tool/call` 和 `tool/result`、工具执行回调的进度，省去中间的 AgentEvent 转换。
- 工具参数、工具结果和错误诊断原样进入轨迹与会话，不再遮盖 `api_key`、`token`、文件名或命令名等字段；模型续轮可以据此修正调用。只有完整参数经检查且与 Pi 解析结果一致时，才保留其原始分片。用户消息记录提示词清单和已接收的附件引用，二进制内容单独存放。工具结果收录面向模型的文本，不收录私有 details。私密思考、签名、系统上下文和供应商连接配置不进入模型输出记录。网页的压缩摘要和工具临时进度仍由原轨迹提供；旧记录中的标题调用（`generate_title`）仍可查看。非法参数不向订阅发送原始片段。调用前的校验会拒绝该调用，并将失败结果交给模型修正。应用日志仍按[日志规范](../code-standards.md#应用日志)脱敏，不影响模型收到的内容。

[依赖](../../cloudflare/package.json)固定使用官方 Cordis 4.3.0 和 DSH 0.4.0-rc.2。[Wrangler](../../cloudflare/wrangler.jsonc) 将 rrule 指向同版本的默认导出入口。[pnpm 配置](../../pnpm-workspace.yaml)禁用 Worker 不使用的 koffi 原生构建，并应用十一处 DSH 版本补丁。dsh-llm 从静态 JSON 导入版本，JSONL 句柄通过 release 方法声明写锁类型，避免引入 POSIX 依赖。查询、附件、默认模型、Agent 循环、Pi 供应商适配器、工作区、SQLite 存储和 API Gateway 的补丁见下文。升级时复核随包源码入口、补丁和构建产物。

[会话测试](../../cloudflare/test/chat-sessions.test.mjs)覆盖重启回放、模型去重、分支继承、互斥写入、中断修复、损坏日志、服务级刷新和批量回滚。[后台生成测试](../../cloudflare/test/chat-runs.test.mjs)通过真实 Worker 接口发起模拟供应商请求，检查隔离的 Durable Object 数据库、跨轮恢复、DSH 订阅和重连、重复工具 ID、各类重试、取消、参数与输出保留、失败恢复和会话删除结果。

#### DSH 会话查询

[查询服务](../../cloudflare/src/chatSessions/query.ts)通过 Cordis 向同一账号的后台插件提供 `ctx.sessionQuery`。官方 `dsh-session-query` 和 `dsh-session-query-sqlite` 固定为 0.4.0-rc.2。上游负责优先读取活动会话、按修订版本复用历史会话、投影快照、事件窗口、过滤、追溯和全文搜索。调用方使用 `observeSession` 后须在 `finally` 中调用 `observation[Symbol.dispose]()`。分支通过会话头的 `parentSession` 追溯，单独继承事件不会建立父子关系。查询范围限于本账号已有的 DSH 日志，未回填 D1 历史，也未开放原始事件 HTTP 接口。

[SQLite 补丁](../../patches/@deepseek-ai__dsh-session-query-sqlite@0.4.0-rc.2.patch)允许宿主提供连接、同步事务和删除后的游标失效通知，保留 Node 打开路径及上游建表、索引协调、FTS5 分词、排序、片段和分页算法。首次全文搜索才打开索引。Worker 使用 Durable Object 自有 SQLite，将上游表名映射到 `dsh_query_` 前缀，独立记录索引版本。Worker 不支持临时表，故每个新查询引擎首次打开时重建活动索引。版本不符时只重建派生表。删除会话与清理两类索引在同一事务完成。

[会话测试](../../cloudflare/test/chat-sessions.test.mjs)覆盖缓存更新、分支、窗口、分页、取消、事务回滚、游标失效和重建。[后台生成测试](../../cloudflare/test/chat-runs.test.mjs)用[仅测试入口](../../cloudflare/test/query-worker.mjs)在 workerd 内查询会话消息，核对生成中、完成后、重载和删除。

#### DSH 附件和上传

[上传宿主](../../cloudflare/src/chatSessions/uploads.ts)使用官方 0.4.0-rc.2 的 AttachmentStore、LocalAttachmentStore、FileUploads、CommandRuntime、ConnectionAuthentication 和 HostConnectionService。FileUploads 直接使用 npm 包，保留流式和 Base64 上传、会话级回执、提交与回滚、消息到达和关闭时回收。上传插件通过 `ctx.agents.get(session.id)` 查询当前 Agent 并校验 Session 对象身份，关闭再打开同一 ID 也无法复用旧回执。官方流式路由只注册到宿主内部的 Connection。Session Controller 安装上游 Agent 解析器，内部上传可以恢复有工作目录的持久化会话。删除会话后上传返回 `session/not-found`。

普通聊天仍使用[现有附件格式](../../shared/chatAttachments.mts)。后台生成时，[轮次准备](../../cloudflare/src/chatSessions/turn.ts)把正文和图片按顺序交给上传服务，接收回执后绑定请求 ID。首条用户事件携带结构化引用，进入日志后由 FileUploads 消费回执。[浏览器](../../web/src/chatDock/upload.ts)在普通聊天中使用官方 FileUploadRuntime.post 发送清单和原始文件组成的 Blob，首轮没有会话 ID 时也可一次提交。尺寸由 X-Chat-Sizes 声明，单文件上限 20 MiB。[后台](../../cloudflare/src/chatSessions/originals.ts)按顺序拆流并校验长度，在受理前由 FileUploads.uploadStream 入库。提取文本和图片继续用于会话文件工具。上传期间按请求临时引用对象，排队附件在收件箱事件持久化后转交待发项，关闭 Agent 时释放剩余临时引用，保留共享对象和已落盘事件。只有 D1 消息保存成功才在 SQLite 事务中登记原件下载路径。上传失败不发起模型请求。原件下载同时核对账号内的会话、D1 消息附件路径和 DO 引用。编辑文本会解除草稿与原件的关联。历史清单继续可读，无法还原从未上传的原件。

[版本补丁](../../patches/@deepseek-ai__dsh-attachment-local@0.4.0-rc.2.patch)给官方本地存储增加 Worker 数据读写和图像编解码入口，保留 Node 路径。[对象存储](../../cloudflare/src/chatSessions/objects.ts)在账号独享的 Durable Object 中按 64 KiB 临时分块、按 SHA-256 去重。原件、归一化图片和变体写入私有 R2，SQLite 事务发布对象键和文件名，临时分块在退出上传时清除，重建宿主时清理未发布分块，并释放中断上传遗留的 `pending:请求 ID` 临时引用。其他会话仍引用的内容继续保留。Worker 不提供本地磁盘路径。会话引用随用户事件和分支继承写入，最后一个引用会话删除时清理原件、别名和变体。和上游一样，已发布但从未写入会话的对象不属于回执清理范围。

[图像编解码](../../cloudflare/src/chatSessions/raster.ts)使用 image-size、Photon 和 libwebp WebAssembly。Worker 不加载原生 Sharp。普通聊天的页面和图片限额沿用项目配置，解码上限为 2048 × 2048 个像素，每次只处理一张。上游仍负责批量校验、归一化策略、编码质量阶梯、按字节预算缩放、变体缓存和并发请求共享。不同编解码器的输出字节和色彩管理可能有差异。参见[附件和回执测试](../../cloudflare/test/chat-sessions.test.mjs)和[后台消息重载测试](../../cloudflare/test/chat-runs.test.mjs)。

#### DSH 默认模型与 Agent 生命周期

[Agent 宿主](../../cloudflare/src/chatSessions/agents.ts)使用官方 AgentDefaultModel。初始化时从 [D1 聊天设置](../../cloudflare/src/assistant.ts)读取默认供应商、模型和可选思考强度，每次开始后台生成时使用本次读取的账号设置刷新。未指定模型的新普通聊天可使用账号默认思考强度。显式选择优先，实际使用的模型进入会话投影，单轮选择不会修改账号设置。[默认模型补丁](../../patches/@deepseek-ai__dsh-agent-default-model@0.4.0-rc.2.patch)允许 Worker 将保存操作交给 D1，沿用上游顺序写入、失败后继续和原配置编辑器路径。更换模型时清除旧的默认思考强度。

[会话宿主](../../cloudflare/src/chatSessions/host.ts)通过官方 AgentRegistry 和 AgentLoop 创建、恢复及释放实例。新会话用 `createFromData` 保留 D1 创建时间，已有会话用 `resume` 打开。写入期间上传与查询共享同一个活动 Session。上游负责独占、初始化失败时回滚和释放句柄。[回执存储](../../cloudflare/src/chatSessions/receipts.ts)先用 D1 提交标记核对中断的任务。AgentLoop 还原收件箱后，宿主在 `setup` 保留标有本会话 `queuedFor` 的待发消息，移除已结束任务和分支继承的父会话待发项。其他输入须全部对应同会话的已结束任务，才能在 `commit` 中清理。遇到未确认的输入会保留队列并返回 `pending_input`，本轮不派发模型。

[循环补丁](../../patches/@deepseek-ai__dsh-agent-loop@0.4.0-rc.2.patch)只处理两处适配。供应商明确拒绝工具时，原步骤重试按宿主指示撤去请求头中的工具。宿主同时注销本轮工具，模型声明和执行校验共用一个可用工具列表，拒绝降级后再下发的工具调用。经过完整校验才发布的工具参数分片带原始接收时间，入库前移除时间标记。普通请求保持上游行为，无外部轮次入口。

[会话测试](../../cloudflare/test/chat-sessions.test.mjs)验证实例注册、重复打开、初始化回滚、动态默认值和选择恢复。[后台生成测试](../../cloudflare/test/chat-runs.test.mjs)在 workerd 内验证保存失败后继续、重载、账号默认值与临时选择、运行状态、取消和释放。

#### DSH LLM 与供应商

模型连通测试、主动搭话、[多云日记](scheduled-tasks.md#写便签)和[戒烟劝告](quit.md#戒烟劝告的模型与开关)共用 [requestLlmText](../../cloudflare/src/llm.ts) 读取一次性文本回复。供应商返回停止原因时，OpenAI 格式接受 `stop`，Anthropic 格式接受 `end_turn` 和 `stop_sequence`。其他原因按未完成处理，即使已有部分文字也会报错。未提供停止原因时仍检查回复是否有正文。

供应商表单与模型分配面板共用同一行，只有当前面板可见、可交互。首次打开「模型分配」时，原表单保留所占高度。模拟慢速加载，用鼠标和方向键来回切换，检查下方「AI 聊天设置」不会在等待时突然上移，切回原供应商后仍能看到未保存的输入。

「个人设置 → 模型供应商」依次展示「文本模型」「语音模型」「模型分配」。在「模型分配」中设置全局默认模型，也可以为各项功能单独指定模型。AI 戒烟劝告的开关在「用户扩展」中，语音朗读开关在助手配置中，会话标题的开关在「运行时插件」中。[供应商表单](../../web/src/LlmProvidersPanel.tsx)在搜索框旁提供「拉取模型」和「添加自定义模型」。搜索只筛选列表。文本模型按 ID 显示为可换行的标签，选中后在下方显示名称、窗口和最大输出等已知信息。筛选后优先保留可见的选择，否则高亮首项。搜索无匹配项时禁用测试。测试选择只在当前页面生效，保存供应商不会把测试选择写成聊天默认值。

[自定义模型弹窗](../../web/src/CustomModelDialog.tsx)共用新增和编辑表单。仅模型 ID 必填，同一供应商按完整 ID 判重，保留大小写。可选显示名称、上下文窗口、最大输出、每次请求的图片数、图片尺寸和压缩阈值。[前端](../../web/src/llmProviders.ts)按十进制解析 K、M，回填完整数值或无损简写。新增后自动选中供测试。编辑、移除也先改草稿，保存供应商后生效。[前后端校验](../../shared/customModel.mts)共用同一规则，[Worker](../../cloudflare/src/llm.ts)只允许手填项写入 `custom: true` 和额外限制，仍使用原有 `llm_providers` JSON。重新拉取时保留自定义项，同 ID 的接口返回不会覆盖本地参数。

[图片限制](../../cloudflare/src/chatSessions/images.ts)按当前供应商和模型作用于每次请求。独立图片和工具返回图共同计数，超限明确报错。选长边 2048、1024 或 768 px 时只等比缩小发给模型的图片，保留原件和预览。「原尺寸」沿用上传处理后的图片，不额外缩小。保留既有的文件、页数和字节限制。

验证时在桌面和手机添加一个 ID 恰好是已有模型前缀的自定义模型，检查高亮、测试连通、重新拉取、保存、刷新、编辑和移除。检查同一供应商其他模型的图像参数和全局模型分配不变。见[表单计算测试](../../web/test/llm-providers.test.mjs)、[供应商保存测试](../../cloudflare/test/custom-models.test.mjs)、[图片请求测试](../../cloudflare/test/chat-runs.test.mjs)和[压缩测试](../../cloudflare/test/ai-chat.test.mjs)。

点击「测试连通」先拉取一次模型列表，合并到当前草稿，保留搜索词和手填项。只对点击时高亮的模型发起一次测试。列表原本为空时使用拉取到的首个文本模型。若供应商不支持模型列表，仍可测试已选模型。测试失败时已拉取的模型仍可选。只有点击「保存供应商」才写入配置。

文本和语音共用[供应商表单布局](../../web/src/settings.css)。连接配置与模型列表并排时，文本模型区最多显示 9 行单行标签，更多模型在列表内滚动查看。上下排列时，列表高度上限为 220px。测试、保存和试听等操作排在模型列表右下角。已保存的供应商在最右侧显示红色「删除配置」。窄屏放不下时按钮自动换行。连接配置超出可用高度时在栏内滚动。展开「高级设置」或添加多条请求头时，检查操作按钮和下方「飞书机器人提醒偏好」的位置保持不变。

悬停、键盘聚焦或轻触「添加语音模型」右侧的问号，可查看选择模型、音色和试听的入口。提示收起后不占用表单空间。

测试连通、拉取模型和保存、删除配置的结果使用[浮动提示](../../web/src/components/ui/toast.tsx)，桌面在右下角，手机在底部。浮动提示显示在对话框和遮罩上方，确保用户在定时任务弹窗中也能看清缺少模型的提醒。测试成功时，绿色对勾旁显示「连接成功」和拉取的文本模型数量，下方显示模型回复。若连接成功但拉取失败，显示警告图标，保留模型回复和拉取失败原因。验证时检查成功、失败和模型列表为空的提示，确认提示可以手动关闭、自动消失，表单不为提示额外占行。

[Base UI 的浮动提示](https://base-ui.com/react/components/toast#varying-heights)通过观察 `Toast.Content` 测量外框高度。内容按文字自然撑开，避免用 `h-full` 让它跟随外框的高度动画。回归时在桌面和手机上交替点「测试连通」和「拉取模型」三轮，每次在上一条提示消失前触发下一条。检查长短提示均完整显示，手动关闭和自动消失正常，浏览器的 `window.error` 事件中没有 `ResizeObserver loop` 警告。

[模型分配](../../web/src/DefaultModelPanel.tsx)左侧选择供应商和文本模型。切换供应商时选中该供应商的默认文本模型，缺少默认值时选首个文本模型，也可手填模型 ID。

- 点「设置全局默认」更新全局模型，并清除[全部 10 项功能](../../shared/modelDefaults.mts)的单独设置。只要还有一项自定义，就能用同一模型再次设置全局默认。只有更换全局模型时才清除原模型的默认思考强度。
- [功能模型下拉框](../../web/src/FeatureModelPicker.tsx)支持按供应商、模型名称或 ID 搜索已配置的文本模型，包括已保存的手填 ID。点选或按回车确认立即保存单项。选「跟随默认」清除该项的独立绑定。搜索、退出和编辑左侧草稿均不写入。保存失败时保留原值并用浮动提示说明原因。
- 选择「未选择供应商」后点「清除全局默认」，通过 [useMascotSettings](../../web/src/useMascotSettings.ts) 只清除[全局配置](../../cloudflare/src/assistant.ts)中的模型，保留单项自定义。未绑定时，手动聊天按[可用模型列表](../../web/src/aiChatModels.ts)自动选择，自动调用需要明确配置。

[模型保存接口](../../cloudflare/src/defaultModels.ts)使用 `PUT /api/assistant/default-models`，传入 `providerId`、`model` 和 `targets`。设置全局默认传 `"all"`，单项保存传只含对应功能名的数组，恢复跟随时两个模型字段同时传空。服务端校验目标和文本模型后，在同一 D1 批次中更新涉及的聊天设置、标题模型和戒烟劝告绑定，再回传三份配置。标题模型保存在 `mascot_chat_settings.titleModel`，旧的 `chat_tool_modes.titleModel` 继续作为兼容回退读取。功能开关、已有会话、固定模型的任务及语音保持不变。

[主动搭话](../../cloudflare/src/mascotSmallTalk.ts)的四种触发、预览和主动关心使用同一选择。新建[侧聊](../../cloudflare/src/chatSessions/branches.ts)、[上下文压缩](../../cloudflare/src/chatModel.ts)及标题模型都优先使用单项指定的模型，其次使用全局默认；标题没有单独设置时跟随当前会话模型。压缩时机和保留范围由会话窗口决定，摘要按摘要模型的窗口分批发送，轨迹和用量记录实际调用。会话标题的开关只在「更多 → 运行时插件」的 `SessionTitleService` 卡片上，随对话更新标题；模型分配只修改标题模型，不改变开关状态。[戒烟劝告](quit.md#戒烟劝告的模型与开关)仍在扩展卡片上单独启停。[朗读和试听](../../web/src/MascotSpeechPanel.tsx)使用语音模型和音色。任务执行时的选择见[定时任务](scheduled-tasks.md#配置与触发)。

验证时在桌面和手机检查跨供应商筛选、键盘确认和退出、单项选择和恢复、更换或重设同一全局默认模型。保存后刷新核对十项模型选择，模拟保存失败后重试。关闭运行时插件中的 SessionTitleService 和扩展中的 AI 戒烟劝告，在个人设置中分别更换这两项的模型并重设全局默认，确认两个开关仍然关闭。[默认模型测试](../../cloudflare/test/default-models.test.mjs)检查独立绑定清除、思考强度和整批回滚。[供应商测试](../../web/test/llm-providers.test.mjs)检查默认文本模型的选择。测试供应商连通不应改写已保存的选择。[设置接口测试](../../cloudflare/test/assistant.test.mjs)验证覆盖、清空、无效输入和实际选用的模型。[前端选择测试](../../web/test/ai-chat.test.mjs)验证同名模型、手填 ID、手选优先和已删除供应商。

「个人设置 → 模型供应商 → 高级设置」按供应商管理[请求头和额外请求体](../../web/src/LlmProvidersPanel.tsx)。文本与语音共用配置。「高级设置」与上方的 API Key 标签左对齐，箭头在文字右侧，收起时不显示请求头数量。

「自动请求头」使用[前后端共用的默认值](../../shared/llmEndpoint.mts)。按协议、模型类型和实际地址显示鉴权来源、生成请求的内容类型、Anthropic 版本和 OpenCode Go 专用头。输入框用占位文字显示默认值，密钥和会话 ID 在发送时生成或填入。拉取模型默认只用鉴权和适用的版本头。[表单](../../web/src/llmProviders.ts)按名称忽略大小写合并已存覆盖，清空或点击恢复按钮移除覆盖。切换到按量地址时不提交 Go 专用覆盖。保存时只写入覆盖值和自定义头，保留动态生成行为。

「自定义请求头」可添加、修改或删除其他请求头。拉取模型和测试连通使用当前草稿，保存时随供应商写入 D1 的 `llm_providers`。前后端[共用校验](../../shared/llmEndpoint.mts)，按名称检查重复项，忽略大小写，拒绝换行、无效字段和由传输层管理的请求头。[接口](../../cloudflare/src/routes/providers.ts)只回显 `User-Agent` 的值。省略 `value` 时只复用同源同名的已存值，空数组删除整组，更换 URL 的协议、主机或端口须重新填写。验证时覆盖新建、保存重开、清空覆盖后测试和保存，确认隐藏值可恢复默认，其他自定义头仍生效。

[请求头合并](../../cloudflare/src/llmHeaders.ts)在协议默认值之后执行。聊天在每步读取凭据时取同一条供应商记录，最终发送前覆盖 SDK 写入的 `User-Agent` 等字段。请求头值不进入模型配置和轨迹。携带自定义头时不自动跟随重定向，语音文件下载不携带这些头。[供应商测试](../../cloudflare/test/llm-headers.test.mjs)、[聊天适配器测试](../../cloudflare/test/chat-llm.test.mjs)和[语音测试](../../cloudflare/test/speech.test.mjs)核对实际请求、修改和删除、换源及轨迹脱敏。手动验证时创建并重新打开供应商，检查已保存的请求头，在手机端修改、删除并测试连通。把地址改到另一站点，添加再删除一行，切回原站点保存，确认原站点的请求头仍然有效。

「额外请求体」保存为同一条供应商配置的 `extraBody`。只接受 JSON 对象，字段明文回显。省略时沿用同源配置，提交 `{}` 清空。它在[发送前](../../cloudflare/src/llmHeaders.ts)按顶层字段合并，允许指定 `temperature` 等参数。模型、消息、工具、流式协议、输出上限和语音格式等由应用管理，遇到冲突会提示字段名。测试连通使用未保存的草稿。拉取模型与下载语音文件都不带请求体。

[聊天适配器](../../cloudflare/src/chatSessions/llm.ts)在每次调用时读取配置，把字符串值中的 `${sessionId}` 替换为当前业务会话 ID。[后台聊天](../../cloudflare/test/chat-runs.test.mjs)首轮和续聊共用同一 ID。直聊、多云对话、标题和压缩都传入对应的会话 ID。没有会话的[文本请求](../../cloudflare/src/llm.ts)、[兼容语音](../../cloudflare/src/speech.ts)和[原生语音](../../cloudflare/src/nativeSpeech.ts)省略含该变量的整个顶层字段。配置了额外请求体的请求不自动跟随重定向。验证时分别在文本和语音页新建、保存、重新打开和清空 JSON，检查无效 JSON 的提示、换源隔离与测试连通的实际参数。

[供应商列表](../../web/src/LlmProvidersPanel.tsx)按模型 API 地址的主机名匹配[预设](../../web/src/llmProviders.ts)，在名称左侧显示 16 像素的[品牌图标](../../web/src/provider-icons.svg)。文本和语音共用这套图标。未匹配的自定义地址保存后，浏览器只从该地址的源请求 `/favicon.ico`，不附带接口路径、查询参数或来源页，加载失败显示地球图标。图标来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，随应用分发[许可证](../../web/public/lobe-icons-LICENSE.txt)。

「计费方式」只在有独立可用订阅地址的 OpenAI 兼容文本[预设](../../web/src/llmProviders.ts)中显示。新配置默认按量付费。选中订阅后，悬停、键盘聚焦或轻触标签旁的问号，通过[悬停提示](README.md#悬停提示)查看套餐说明。提示不占用表单行高。表单从 `baseUrl` 识别选项，保留手填地址，未匹配时显示「自定义地址」。切换时填入对应地址和预设模型，切回已存地址时恢复其模型。拉取与测试读取草稿，保存后才更新原供应商记录。共用同一 API 地址的套餐、限定指定客户端或仅限个人交互的套餐不单列。

- [OpenCode Go](https://opencode.ai/docs/console/go/) 的三个档位共用订阅地址。两个计费方式均预设 `deepseek-v4.1-flash`，参考窗口取自 Pi 的 `opencode` 目录。按[会话要求](https://opencode.ai/docs/console/harnesses#sessions)，仅在官方 Go 路径为生成请求补充客户端标识与 `x-opencode-session`。[聊天和标题](../../cloudflare/src/chatSessions/llm.ts)沿用业务会话 ID，[连通测试等独立请求](../../cloudflare/src/llm.ts)使用临时 ID。用户配置的请求头优先。
- [Step Plan](https://platform.stepfun.com/docs/zh/step-plan/integrations/reasoning-api) 与按量接口共用 Step API Key。两个地址都预设 [Step 3.7 Flash](https://platform.stepfun.com/docs/zh/guides/models/step-3.7-flash) 和 [Step 5](https://platform.stepfun.com/docs/zh/guides/models/step-5)。
- 腾讯云混元按量接口使用 [TokenHub](https://cloud.tencent.com/document/product/1823/130051)。[企业版轻享](https://cloud.tencent.com/document/product/1823/131173)和[专业套餐](https://cloud.tencent.com/document/product/1823/130659)均可选 `auto`，路由目标不固定，不推断上下文窗口。按量与订阅需分别申请 Key，即使同源，切换时表单也要求更换已保存的 Key。

[预设测试](../../web/test/llm-providers.test.mjs)检查地址识别和图标覆盖，[供应商接口测试](../../cloudflare/test/quit-advice.test.mjs)检查参考窗口，[请求头测试](../../cloudflare/test/llm-headers.test.mjs)检查 Go 请求路径和会话隔离。验证时在桌面和手机上用键盘和点选切换计费方式，检查 Esc 取消、保存并重新打开、手填地址、腾讯云换钥及语音页不展示计费选项。

[LLM 宿主](../../cloudflare/src/chatSessions/llm.ts)在每个 Cordis 宿主中注册官方 LlmRuntime、`dsh-llm-pi-ai` 插件和只读 CredentialProvider。[回复处理](../../cloudflare/src/chatSessions/reply.ts)在受理时复用本轮模型选择已读取的 [D1 供应商](../../cloudflare/src/llm.ts)列表，通过官方 `ctx.agents.list()` 和 `agent.model.current()` 保留已打开会话的模型。只读会话、文件和布局操作不刷新供应商。只注册有密钥且包含文本模型的供应商。新增、修改和撤销通过官方 `piAiProviders.register`、`replace` 和注册句柄完成。仅轮换密钥时复用原适配器和模型集合。官方适配器配置只持有密钥引用，调用时从 D1 重新读取并核对供应商 ID、协议和原始地址。主聊、侧聊、同步发送、定时聊天、标题和历史压缩均通过官方适配器逐步解析凭据，工具执行期间换钥会在下一步生效。密钥写入仍走现有设置接口。

OpenAI 兼容接口使用 `openai-completions`，Anthropic 使用 `anthropic-messages`。模型名称、窗口、输出上限、图片能力和思考级别来自已保存的选项、[模型目录](../../cloudflare/src/modelWindows.ts)和[协议规则](../../shared/llmEndpoint.mts)。四格计划保存的 `none` 在 DSH 中对应 `off`。上游负责模型校验、准备调用、图像预算、流式转换、工具参数、用量和结束原因。[请求补丁](../../patches/@deepseek-ai__dsh-llm-pi-ai@0.4.0-rc.2.patch)额外导出包内的 `catalogModels`、`mapStopReason`、`toStreamChunks` 和请求钩子类型，并为 Pi 的 fetch 选项增加 Cordis 钩子，按配置恢复完整路径及查询参数，保留 SDK 附加的参数。[请求投影](../../cloudflare/src/agent/request.ts)把 D1 已压缩历史和当轮的未脱敏工具结果交给官方转换器。适配器的请求钩子只在本轮会话命中时提供输入和 SDK 事件观察器。已上传的用户图片走官方附件投影，只有同步发送和工具产生的内联图片需要在前缀校验前补回。签名和原始参数仅在本轮内存中保留。标题和上下文压缩通过独立的短生命周期 LLM 实例发出，完成后释放，不写入对话日志。上游继续负责供应商快照、模型与凭据校验、思考前缀校验、空闲超时、流转换、迭代器清理和取消。

[协议适配](../../cloudflare/src/chatStreams.ts)保持非流式文本接口的 JSON 请求，把单条 JSON 响应转为 SDK 所需的事件，使用 `eventsource-parser` 处理分片，兼容只发 `[DONE]` 的文本接口、Anthropic 起始帧正文和独立的用量帧，保留小窗口的输出预算。OpenAI 兼容接口的 JSON 和流式回复按顺序拼接文本块，顶层缺少用量时读取首个 choice 的统计。普通聊天和[摘要请求](../../cloudflare/src/chatAuxiliary.ts)均检查 HTTP 200 中的供应商错误码。[紧急摘要](../../cloudflare/src/chatSummary.ts)遇到上下文溢出时拆分输入重试。Anthropic JSON 工具调用通过输入增量传递参数。SSE 模式优先采用实际输入增量，仅在没有参数增量时于工具块结束前补发起始帧中的完整参数。支持思考强度的自建模型使用自适应思考，沿用本轮输出上限。只有纯文本接口收到明确的结束标记才补全缺失的结束原因。单元测试可注入适配器模拟流，业务发送统一调用官方适配器。

[LLM 测试](../../cloudflare/test/chat-llm.test.mjs)通过[仅测试入口](../../cloudflare/test/query-worker.mjs)在 workerd 内调用官方适配器，模拟两种供应商响应，覆盖热更新、密钥轮换和清除、思考强度、工具调用、错误、流取消及默认模型恢复。原生 AgentLoop 测试通过 `followup` 发起一次调用，等待空闲并关闭会话，再由 SessionQuery 读回应答。业务工具及超限恢复见[后台测试](../../cloudflare/test/chat-runs.test.mjs)。

#### DSH 工作区注册表

[工作区宿主](../../cloudflare/src/chatSessions/workspace.ts)在每个 Cordis 宿主 实例内加载官方 Storage、SQLite 后端、StorageDomain 和 WorkspaceRegistry。[SQLite 补丁](../../patches/@deepseek-ai__dsh-storage-sqlite@0.4.0-rc.2.patch)允许宿主注入 Durable Object 的连接和同步事务。宿主把存储表名映射到 `dsh_storage_` 前缀，单独校验物理版本，避免改写整个数据库的 `user_version`。上游继续管理表结构、单元版本、批量写入、数据校验、变更事件、操作队列和未完成变更的恢复。原生 Node 路径保留。

[会话宿主](../../cloudflare/src/chatSessions/host.ts)按当前单账号模型使用“四格计划”目录。Worker 临时文件系统只提供可被上游 `realpath`、`stat` 校验的目录。工作区标识、顺序、标题、成员、置顶和归档保存在 SQLite，技能沙盒仍按每次调用建立和回收。空账号由 `initializeDefault` 初始化，新建会话时按目录解析或创建登记，把规范路径写入会话头的 `cwd`，再关联到工作区。读取目录通过 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)`。恢复会话保留原有归属，不给没有 `cwd` 的历史补写路径；`attachSession` 不再比对会话头的 `cwd`，但同一个会话不能同时归属两个工作区。删除工作区登记保留会话和目录，重新启动不会自动重建已删除的登记。

[聊天路由](../../cloudflare/src/routes/chat.ts)以 D1 的置顶结果为准，将普通聊天的置顶变更传给 [聊天宿主](../../cloudflare/src/chatHost.ts)。直接发送且没有 DSH 日志的会话不创建占位记录。同步失败时保留 D1 更新，后续打开后台会话时按会话摘要再次同步。DSH 归档使用官方活动检查，普通归档拒绝正在执行的轮次，显式要求停止时由 Agent 取消对应的模型请求。当前网页没有新建归档入口。永久删除会话时，同步事务清理事件、索引和附件后，[注册表补丁](../../patches/@deepseek-ai__dsh-workspace@0.4.0-rc.2.patch)清除该 ID 的会话头缓存，再通过官方接口移除置顶、归档与成员记录。

[会话测试](../../cloudflare/test/chat-sessions.test.mjs)覆盖路径与会话头校验、排序、显式移除、写入失败恢复、删除缓存及重建。[后台任务测试](../../cloudflare/test/chat-runs.test.mjs)通过[仅测试入口](../../cloudflare/test/query-worker.mjs)核对工作区身份、多轮对话的归属、网页置顶、归档、主动停止和删除。工作区管理接口未对公网开放。

### DSH Session Controller

[控制器装配](../../cloudflare/src/chatSessions/controller.ts)在九项会话宿主服务就绪后加载官方 npm 包。TypertRegistry 注册会话、访问控制、命令、上传和 LLM 的完整生成描述符。RemoteAccess、API Gateway 和 Session Controller 由 Cordis 管理生命周期。会话包保留 20 个会话方法和 `skills/list`，包括 `control`、`follow`、按游标读取事件、投影、创建、模型选择、发送、排队、取消和分支。控制器未激活时宿主初始化失败，普通聊天请求返回错误。

- **主会话后台生成**由聊天宿主受理并持有，DSH AgentLoop 执行。页面断开不触发取消。主动停止通过同一 Agent 的信号中断当前请求和工具，DSH 侧取消也通过中止信号通知业务代码。D1 保留请求幂等、业务写入确认和摘要边界，压缩失败或回复未成功时不会提交新边界。
- **读取与生命周期**使用原生 `session/follow` 快照和增量。默认被动读取不创建 Agent。打开 `assistantStream` 后，同一实例内重新订阅能取得生成中的片段。实例重建后可读取持久化事件，未提交分片只存在内存中。普通聊天在队列处理完毕后释放 Agent。原生创建、主动激活及上传恢复的 Agent 由控制器持有，内部调用方不能再对同一 ID 打开独占写入。
- **宿主能力**使用工作区的临时目录配置 LocalFileSystem 和 WorkingDirectory。SessionTitle 使用上游文档的 8 词、96 字节回退上限和 120 字节标题上限，记录本地回退标题，未再注册模型生成器。网页标题和正式消息仍以 D1 为准。技能目录读取宿主 SkillRegistry，未将四格计划的沙盒技能导入该注册表。
- **访问边界**浏览器只能调用下文列出的读取接口。原生发送与分支仅供宿主调用。对外的侧聊接口由聊天宿主管理 D1 对话和分支关系。

[会话测试](../../cloudflare/test/chat-sessions.test.mjs)验证网关参数和权限、改名、技能目录、上传恢复、控制基线、实时增量和冷读分页。[Worker 测试](../../cloudflare/test/chat-runs.test.mjs)验证生成中重连、取消与重载。[模型测试](../../cloudflare/test/chat-llm.test.mjs)使用[隔离入口](../../cloudflare/test/query-worker.mjs)验证原生创建、选型、发送、等待、重复请求去重和侧聊分支。

### DSH Session Controller 客户端

[普通聊天页](../../web/src/chatPlugins/ChatPlugins.tsx)按需加载[客户端](../../web/src/chatPlugins/sessionClient.ts)。[前端依赖](../../web/package.json)固定使用 DSH 0.4.0-rc.2。[Vite](../../web/vite.config.ts)将依赖桌面模块加载器的客户端入口指向 npm 包内源码。Cordis 按顺序加载 Connection、TypertRegistry、API Gateway、命令、子代理、上传和会话描述符，再安装上传服务和完整的 Session Controller。聊天发送、取消和附件读写继续走四格计划的接口。

[普通聊天、侧聊、收件箱和摘要](../../web/src/chatPlugins/observe.ts)共用同一客户端。会话 ID 进入 `session/control` 目录后，每个使用方通过 `sessions.retain` 持有同一会话的绑定，共享一条被动 `session/follow`。使用方退出时释放自己的引用。摘要仅在面板可见时由[插件宿主](../../web/src/chatPlugins/host.tsx)持有。仅在 D1 中存在的历史仍可显示消息和文件，打开时不会创建 DSH 日志。

[聊天路由](../../cloudflare/src/routes/chat.ts)将登录后的 `/api/chat/dsh/api/` 请求交给当前账户的聊天宿主。[Worker 连接](../../cloudflare/src/chatSessions/browser.ts)仅允许 HTTP 读取 session 的 list、events、page、search、projections、state。同源 WebSocket 通过 `remote.mux` 承载 `$events`、`session/control`、`session/follow`。跟随强制被动读取，避免占用下一轮的写锁。只有持久会话删除才广播移除。退出登录或改密时断开相应订阅，过期后拒绝新流和下行数据，后台任务独立运行。

[网关补丁](../../patches/@deepseek-ai__dsh-api-gateway@0.4.0-rc.2.patch)导出上游的 RemoteStreamMuxConnection 调用入口并使用标准 OPEN 状态值。帧校验、流量预算、顺序发送和取消仍由网关执行。workerd 负责升级和控制帧，WebSocketPair 的同步发送只确认交给运行时。开发代理开启 WebSocket 转发并保留原始 Host。

[浏览器传输测试](../../web/test/session-client.mjs)通过 Miniflare 接入真实 Worker。[后台任务测试](../../cloudflare/test/chat-runs.test.mjs)覆盖入列、生成中重连、冷读、删除和卸载。[路由测试](../../cloudflare/test/routes.test.mjs)覆盖登录、来源和权限。[构建测试](../../web/test/static-loading.test.mjs)检查按需加载。

### 侧边聊天和执行链

[分支服务](../../cloudflare/src/chatSessions/branches.ts)在 `/sessions/:id/branches` 列出或创建侧聊。聊天页仅在已写入 D1 的消息旁显示分支入口，正在生成和中断的内容不能作为分支起点。现有路由要求 24 位十六进制会话 ID，且队列处理完毕后释放 Agent。上游 Controller.fork 分配自己的 ID 并保留 Agent，因此宿主用 SessionQuery.observeSession 选择用户事件或完成轮次，调用官方 SessionData.fork，刷新后关闭句柄并登记工作区。新侧聊按单独设置、全局默认、主会话模型的顺序选择，在创建时保存选中的模型。已指定的模型失效时提示重新配置。D1 批量写入新的子会话和截点以内的文字快照，保留独立 ID，不复制待执行草案或计费数据。旧会话缺少 DSH 事件时使用 D1 文字快照。DO 的 chat_branches 保存父子关系、起点和继承条数，主列表、未读列表排除子会话。D1 和 DO 分别提交，不具备跨库事务。主会话有侧聊时拒绝直接删除。

[侧聊面板](../../web/src/chatDock/SideChat.tsx)使用聊天页内的 DSH SnapshotStore 按子会话 ID 保存草稿。收起、关闭标签或切换会话后重开仍能继续输入。「补充要求」聚焦输入框，只在草稿为空时填入提示语。受理请求和请求 ID 由聊天页管理。切换标签不会中断受理，重开时等待受理结果。同一草稿在受理结果不明时重试复用请求 ID。发送受理后只清除已提交的原文，删除分支成功后清除该分支的草稿。草稿不写入浏览器存储或数据库，聊天页卸载后释放。侧聊订阅随组件卸载释放，后台任务继续。见[面板生命周期测试](../../web/test/chat-plugins.test.mjs)。重开时和主会话共用[恢复判断](../../web/src/chatRuns.ts)，先查询任务再读取历史，已保存的回复不再订阅。侧聊只展示继承记录后的消息。分支列表在侧聊状态变化、重连和页面重新可见时刷新。收到提交回执后应用看板操作并从 D1 读回消息及草案状态。主会话从不回读子会话内容。

侧聊与主聊共用[聊天宿主](../../cloudflare/src/chatHost.ts)的请求互斥、保活和取消，以及[回复处理](../../cloudflare/src/chatSessions/reply.ts)的提交逻辑。旧的直接发送入口 `/send` 不接受子会话 ID。无附件且关闭个人上下文的侧聊只讨论，不挂载文件、技能、MCP 或业务工具。纯文字首发通过宿主 Typert Gateway 调用 Session Controller 的 `prompt` 一次，入队前已挂载与主会话相同的[执行逻辑](../../cloudflare/src/agent/loop.ts)。所有侧聊从 D1 读取分支历史及独立摘要，复用主会话的模型预算、压缩、错误恢复、取消和用量统计。显式选模型或历史中有 D1 独有消息都不切换执行链。开始执行后失败不会换入口重试。回归见[并发、取消和分支隔离](../../cloudflare/test/chat-runs.test.mjs)。

### DSH 会话与网关兼容性

以下为接入前 Cordis 4.3.0、DSH 0.4.0-rc.2 的隔离验证结果。线上会话仍走[四格计划 API](../../web/src/api.ts)和[后台生成接口](../../web/src/chatRuns.ts)。Resources 只使用 Typert 的结果和错误协议，不依赖远程会话服务。

| 验证对象 | 实测范围 | 对接条件 |
| --- | --- | --- |
| Session Controller 客户端 | Chrome 加载官方浏览器包，测试加载器执行原厂模块工厂，内存传输提供模拟服务端。列表、打开、向前分页、两个持有者共享一次跟随、运行状态和投影更新、释放均通过 | 浏览器包依赖 `window.__ModuleLoader__`。正式集成使用随包源码入口及上游 Connection、Gateway 和文件上传服务，远程方法受服务端权限限制 |
| Typert | 客户端挂载会话包 21 个描述符（20 个会话方法和 `skills/list`），另挂载命令和子代理描述符。Worker 通过官方 `/typert` 入口注册和卸载会话包 | 描述符提供参数校验和调用信息。四格计划的字符串 `content` 无法通过 `session/prompt` 的严格校验，需提供 `requestId`、`sessionId`、`mode` 和内容片段数组 |
| API Gateway | 按[项目配置](../../cloudflare/wrangler.jsonc)在独立目录用 Wrangler dry-run 构建，再用 workerd test 执行。官方 Gateway 与 Registry 配合测试权限服务和会话服务完成 `session/list` 调用 | 缺少接收服务时报 `gateway/service-unavailable`，参数名错误时报 `gateway/arguments-invalid`，拒绝访问时报 `remote-access/denied`。测试覆盖进程内调用，未覆盖真实鉴权、HTTP 接入或 WebSocket 复用 |

**会话列表**　四格计划的 `GET /api/chat/sessions` 返回 `sessions` 和 `nextCursor`。将该响应直接交给 Gateway 客户端会失败。DSH 调用 `api/session/list`，入参在 `payload.args._request`，响应要求 `server-response`、匹配的 `rpcId` 和包含 `value.items` 的成功结果。

**历史与恢复**　连接先收 `$events` 的 ready 帧，再通过 `session/control` 获取投影基线。`session/follow` 快照携带会话头、按序记录、游标、投影的 `asOfSeq` 和生成流的 `revision`。打开后需检查 `openState`，仅等待 `ready` 不能排除错误。模拟重连时控制流重建，仍健康的跟随流继续使用。单独断开跟随流后，客户端重新订阅。跨轮历史和投影版本由 DSH 管理。[业务回执](../../shared/chatRuns.ts)和[轨迹](../../shared/trajectory.ts)按请求 ID 关联。

**Session Controller 服务端**　用 Wrangler 4.147.0 和 workerd 1.20261001.1 验证原版服务端入口，按顺序遇到以下问题。实验未修改上游源码和项目的 Worker 配置。

1. 补齐 npm 依赖后，`dsh-util-time` 默认导入 `rrule`，但 Wrangler 选中的 `rrule@2.8.1` 的 ESM 入口没有默认导出。实验将该包指向同版本的 `rrule/dist/es5/rrule.js` 后构建通过。
2. 在 workerd 加载时，`dsh-llm` 用 `createRequire(import.meta.url)("../package.json")` 读取版本，打包后的模块 URL 为空。实验为独立入口指定 `file:///dsh-llm/lib/index.js` 并将真实的 `dsh-llm/package.json` 作为 JSON 模块加载。这个设置只用于定位依赖，不能给整个应用共用同一个模块 URL。
3. 此时原版模块可加载。注册官方 Typert、Gateway 和测试用的访问控制后，Cordis 仍未激活会话控制器。它还缺少 `agentDefaultModel`、`agents`、`llm`、`attachments`、`fileUploads`、`sessions`、`sessionProjections`、`sessionQuery` 和 `workspaceRegistry` 九项服务。

## 更多与聊天能力

[聊天页](../../web/src/AiChatPage.tsx)在首次打开「更多」、多云日记或轨迹时才加载相应面板。切换后保留已打开面板的状态。首次从侧栏打开「更多」时选中「插件 → MCP」，从日记或任务通知进入时可直接选中定时任务。面板加载失败后仍可切回对话。[分组测试](../../web/test/chat-catalog.test.mjs)核对 MCP、工具和定时任务的分组、标签和搜索框。

[聊天页](../../web/src/AiChatPage.tsx)侧栏展开「助手」后，用纯文字列出助手对话、日记和助手配置，文字与「助手」左对齐。在这些子页或「更多」中点[主导航](../../web/src/SidebarQuickRail.tsx)的「AI 聊天」可切回原会话并保留草稿。顶栏只在普通聊天中显示会话标题，手机端保留侧栏开关。新聊天发送第一条消息后才显示「对话」「轨迹」与会话摘要、侧边栏开关（会话文档）；它们垂直居中对齐，选中标签的下划线贴住顶栏底边。[顶栏工具栏](../../web/src/ai-chat.css)将会话摘要和文档入口统一靠右排列，开合过程见上文的[面板样式](../../web/src/chatDock/dock.css)。

侧栏「助手」和 MCP 配置中的格式示例使用[共用折叠区](README.md#共用的折叠区和下拉框)。

[多云日记、助手配置和「更多」](../../web/src/ai-chat.css)共用[工作区边距](README.md#工作区边距)，与计划总览对齐。[页面加载和失败提示](README.md#按需加载)在主栏可用区域居中，沿用主栏底色。输入框收起后，右下角的气泡不再挤占提示的高度。「更多」的空列表卡片样式只在标签面板内生效。

从侧栏进入[更多](../../web/src/ChatMorePanel.tsx)后，保留全局快捷栏、聊天侧栏和面包屑，面包屑在「更多」后追加当前[标签](../../web/src/chatMoreTabs.ts)的名称；进入感知范围的页面配置后继续追加页面名称，点面包屑中的「感知范围」返回总览。内容区顶部的下拉菜单只切换分组，右侧一行标签随分组更新。切换分组时，下拉箭头和标签栏的起点保持不变。菜单与分组按钮等宽，从上到下依次显示「插件」和「能力」。两项文字居中，不带图标。「插件」包含 MCP、技能、扩展、[定时任务](scheduled-tasks.md)、[角色](../../web/src/AiChatRolesPanel.tsx)和[性格](../../web/src/MascotPersonalitiesPanel.tsx)六个独立标签。「能力」包含工具、感知范围、Agent 循环和运行时插件。首次切到「能力」显示工具。两组分别保留上次选择的标签，切回聊天后再打开「更多」会回到离开时的标签。窄屏将搜索框移到导航下方。切换标签时下划线横向滑动，内容直接切换。开启「减少动态效果」时立即切换。输入栏和助手配置的「管理角色」直接打开「插件 → 角色」。[角色](../../cloudflare/src/aiChatRoles.ts) 提供身份与指令，不决定工具和技能的开关。定时聊天的每次执行都沿用普通聊天的工具循环和重复调用保护。

内置工具使用[表格](../../web/src/AiChatToolsPanel.tsx)。感知范围使用[可展开的表格](../../web/src/PerceptionOverview.tsx)。[运行时插件](../../web/src/RuntimePluginsPanel.tsx)使用按控制方式分组的表格，顶部搜索框旁可筛选，点击插件打开详情。MCP、技能、扩展、角色和性格共用[卡片](../../web/src/ChatCatalogCard.tsx)。列表随可用宽度从三列变为两列、单列。MCP、技能列表、角色、扩展和性格的末行卡片与上方各列等宽并靠左排列，其余列表的末行卡片均分空间。表格、卡片和定时任务列表共用技术标签。角色指令和性格口吻均为 `System Prompt`，内置工具为 `Tool`，两项日记扩展为 `Context`，全局感知为 `Global`，服务为 `MCP`，技能和技能市场为 `Skill`。长期记忆使用 `Memory`，主动关心和 AI 戒烟劝告使用 `AI`。其他扩展按标识区分上下文自动压缩 `Context Management`、重复调用保护 `Guardrail`、工具调用摘要 `Observability` 和飞书机器人提醒 `Webhook`。定时任务列表显示 `Scheduler`，点击任务查看运行详情。[更多面板](../../web/src/ChatMorePanel.tsx)独立管理当前标签、各页搜索词和运行时插件筛选，只渲染当前页的列表。聊天页可直接打开角色或定时任务，进入助手的角色页时按需读取每日对话。[本地搜索](../../web/src/chatCatalog.ts)忽略首尾空格和英文大小写，匹配卡片名称和说明、工具标识或 MCP 服务的协议、地址、工具名、标题和说明。筛选只影响显示，保存 MCP 配置时保留被筛掉的服务。

「更多」的[标签面板](../../web/src/ai-chat.css)在工作区右边缘显示纵向滚动条，列表与顶部导航、搜索框对齐。滚动工具列表时表头保持可见。工具按「计划总览」「戒烟」「历史」「会话附件」等分类分组，各组标题旁显示当前匹配的工具数。搜索或筛选后只显示有结果的组。扣除顶部导航后，主栏可用高度不超过 470px 时，标签、表头和列表随页面一起滚动。

点击[角色卡片](../../web/src/AiChatRolesPanel.tsx)打开编辑弹窗。右上角的开关独立控制启停。当前角色名旁显示「已选中」，停用后显示「已选中 · 已停用」。

[聊天页](../../web/src/AiChatPage.tsx)进入「更多」时记住入口。普通聊天标记当前会话或草稿中选定的角色，未选时所有卡片都不显示「已选中」。助手对话、日记和助手配置使用[多云的独立角色](#多云对话的助手信息)。切换标签和搜索不改变选择。角色页只管理角色，新对话从侧栏「新聊天」创建。

- [内置工具](../../cloudflare/src/chatTools.ts) 在服务端注册。[工具页](../../web/src/AiChatToolsPanel.tsx) 通过 `GET /api/chat/tools` 读取开关，`PATCH` 一次只改一个工具或保存一项工具定义；开关保存在 `settings.chat_tool_modes`，自定义定义保存在 `settings.chat_tool_definitions`。
  - 工具表格默认显示「全部」，每行显示工具名称、英文函数名、分类、标签、说明和开关。`skill` 和 `run_skill` 由服务端目录标为固定工具，归入「固定工具」类；两者在启用列显示已开启且禁用的开关，不能切换，也不接受模式修改，不计入感知范围的配置选项；函数定义仍可编辑。表头的「全部分类」下拉菜单按服务端目录的 `group` 筛选，显示每类的匹配数和当前选项。选中后按钮显示分类名。窄屏表头保留工具名称和分类菜单，行内保留英文函数名。「内置工具」标题和启用统计仅供读屏，表格紧接顶部导航。启用数和总数包含固定工具，不受筛选影响。「界面感知」（`system`）下按工具详情的 `page` 分为「计划总览」（见[看板工具](board.md#聊天操作计划总览)）、「戒烟」（查看戒烟进度）和「历史」（历史检索）。每次打开菜单时，「界面感知」与「聊天」默认展开。点击分组标题可独立收起或展开该组，菜单保持打开，筛选结果不变。每个选项显示图标和匹配数。顶部「全部」显示所有工具，下一项「固定工具」只显示这两个固定工具，「全部界面」只选中界面感知下的所有子项和未指定页面的站内工具。「聊天」下的[会话附件](../../cloudflare/src/chatFileTools.ts)（`attachments`）单独成类，包含列出、搜索和读取附件。表格按菜单顺序排列，搜索覆盖所有分类，也可匹配完整路径。隐藏没有匹配项的分类，原分类没有结果时显示「全部」中的匹配项，清空搜索后恢复原选择。见[目录测试](../../web/test/chat-catalog.test.mjs)和[注册测试](../../cloudflare/test/chat-tools.test.mjs)。
  - 工具行尾的铅笔按钮直接打开编辑表单；点击工具行或感知范围卡片则打开配置，顶部展示状态、开关和[工具定义](../../web/src/ChatToolDefinition.tsx)，再列出使用范围、调用条件和提问示例。标题栏的「编辑」位于「原理」左侧，只在配置页显示，进入原理后隐藏。`GET /api/chat/tools` 为内置工具和固定工具附带服务端实际注册的 `parameters` JSON Schema，只读状态直接渲染 `name`、`description`、`parameters` 的标准 JSON（可复制），不再维护前端参数副本。前端与 Worker 共用[聊天工具参数](../../shared/chatToolParameters.ts)和[看板工具参数](../../shared/boardToolParameters.ts)；固定工具的 `skill`、`run_skill` 参数也定义在共用文件中。历史检索的 `source` 枚举及可用范围按当前工具开关和个人日记授权生成。参数和返回值下方仍保留中文调用提示与结果说明；查看定义不会执行工具。弹窗与行尾共用开关和保存逻辑，修改成功后同步显示服务端返回的状态，下一条消息生效。保存失败时保留原值并用浮动提示说明原因。工具关闭或缺少上游授权时仍可查看说明，关闭弹窗后保留分类和搜索词。
  - 弹窗标题栏可点「编辑」打开表单，修改显示名称、说明和参数定义 JSON。中文显示名称仅用于工具列表、详情和感知范围等界面展示，不随模型声明发送；列表的「说明」列在覆盖默认说明后显示自定义内容。英文函数名由程序绑定，不能修改。说明和 `parameters` 由[共享校验](../../shared/toolDefinition.ts)检查非空、长度、JSON Schema 结构和可编译性后保存到 `settings.chat_tool_definitions`，与当前默认不同的字段才写入；显示名称、说明和参数都与当前默认相同时移除覆盖。目录对已保存覆盖的工具返回 `customized: true`、`defaultLabel`、`defaultDescription` 和 `defaultParameters`，弹窗据此显示「自定义工具定义」并提供「恢复默认」。未修改的字段继续使用默认或运行时内容（例如日期、授权范围和技能沙盒说明）。关闭弹窗或点「取消」丢弃草稿，保存失败保留草稿和原值并用浮动提示说明原因。保存的值由[聊天扩展](../../cloudflare/src/chatExtensions.ts)在下一轮请求替换同名工具的说明和参数，覆盖内置、看板、附件、技能和固定工具；中文显示名称不改变模型声明，执行逻辑、权限、开关和依赖关系不变。Agent 循环的只读目录也显示当前自定义定义，但不提供编辑和保存入口。
  - 内置工具与 MCP、系统扩展共用 [PrincipleModal](../../web/src/ChatPrinciple.tsx)。点右上角「原理」查看[内置工具原理](../../web/src/ChatToolPrinciple.tsx)，按工具说明何时提供声明、DSH 如何调度和执行、结果如何返回或保存。每个示例沿用该工具的提问并展示固定参数。每步「源码」展示构建时[从项目和 DSH 提取的片段](../../web/scripts/chatExtensionSource.ts)及行号。查看示例和源码不执行工具、不读取个人记录。点「返回」或按 Esc 回到配置并保留滚动位置。点「×」或遮罩直接关闭。
  - 计划和戒烟查询接受按需开启（`on_demand`）和关闭（`off`）。未设置或原先选了自动附带的查询均按开启处理。开启时仅提供工具声明，模型调用后才读取记录。关闭的工具不会进入本轮工具列表，也不会读取或附带对应记录。若本轮 `includeContext` 为假，两项均不加载。已有对话和日记按各自的规则保留。`read_plans` 沿用[看板](board.md)的持久计划补齐规则、剩余天数分栏和格内排序，先列今天计划，再列三天计划，合计最多六条。
  - [创建计划](../../cloudflare/src/planTools.ts)（`create_plan`）默认关闭，与 `read_plans` 独立。开启后，[聊天扩展](../../cloudflare/src/chatExtensions.ts)只向用户发送的普通聊天和多云对话提供工具，定时任务不加载。普通聊天遵循会话的 `includeContext`，显式关闭时不提供。看板接话默认暂停查询仍可按用户要求创建。工具声明附带当前北京时间，指示模型只在用户明确要求新增时调用，信息不足先询问。每轮最多成功一次，回复和计划[一起保存](board.md#写入与刷新)。见[工具测试](../../cloudflare/test/chat-tools.test.mjs)和[定时聊天测试](../../cloudflare/test/scheduled-chats.test.mjs)。
  - [计划总览的四格查询和操作](board.md#聊天操作计划总览)：`read_plans`（「查看近期计划」）默认开启；`read_plan_board`（「查看计划总览」）、`update_plan`、`set_plan_completion`、`set_plan_state` 默认关闭，修改、完成或移出既有计划需同时开启 `read_plans`、`read_plan_board` 和对应操作。`create_plan_tag` 和 `set_recurring_cutoff` 也默认关闭，各自独立开关，不依赖两个读取工具。[聊天扩展](../../cloudflare/src/chatExtensions.ts)只在允许结合记录的用户对话加载这些工具，定时任务只加载 `read_plans`，不加载 `read_plan_board`、写入、标签或换日工具。关闭 `read_plans` 会同时停用 `read_plan_board`、三个 task 工具、历史检索的计划来源和改期草案。普通聊天与多云均可在回复中确认、取消或补充要求。配置示例、原理和源码索引见[看板工具目录](../../web/src/boardToolCatalog.ts)和[目录测试](../../web/test/chat-catalog.test.mjs)。
  - [历史检索与改期草案](#搜索历史和确认改期)默认按需开启，分别支持关闭。关闭上游工具时只提示依赖条件，保留各自的开关。
- [更多 → 能力 → 感知范围](../../web/src/MascotContextPanel.tsx)按[产品页面目录](../../shared/productContext.ts)展示全局感知和页面感知，支持按页面和关联项搜索。
  - 首次读取时在标题下方的可用区域居中显示[四格加载提示](../../web/src/PageLoading.tsx)。主栏可用高度不超过 470px 时，加载期间收起标题，图标与提示文字并排。切换标签时保留已读取的感知配置。感知范围与 MCP 页共用服务配置，保存后同步更新；打开 MCP 页或展开包含 MCP 服务的感知行时才会发起工具发现。
  - [感知表格](../../web/src/PerceptionOverview.tsx)将全局单独列在首行。其余页面按「全部页面」「单独配置」「沿用全局」筛选。页面按产品模块分为「计划」「AI 与助手」「健康」「记录与生活」「更多」「设置」六组，分组行可独立收起或展开，默认全部展开；分组内容用[折叠区](../../web/src/components/ui/collapsible.tsx)做高度过渡，收起或展开时模块与页面行一起移动。筛选或搜索后没有页面的分组隐藏，搜索词变化时重新展开所有分组。分组计数显示当前筛选下该组的页面数。二级页面相对模块标题缩进，左侧用竖向引导线标示层级；分组内的表格保留与原表一致的列宽。分组行的展开按钮位于组名和页面数右侧。
  - 顶部「全局」行展开后显示「全局共用」，页面行展开后只显示去除共用项后的「本页添加」。没有可展示卡片的行只保留「配置」按钮。有卡片时，点「配置」右侧的箭头或行内其他位置可展开或收起，同时最多展开一行。分组高度随内容变化。每项能力用[来源页同款卡片](../../web/src/ChatCatalogCard.tsx)展示。内置技能、用户技能、工具、扩展和 MCP 服务沿用来源页的图标、标签、说明与启停开关，卡片上的开关直接修改对应能力的状态并同步来源页，点击卡片打开与来源页一致的详情（技能编辑、产品手册、工具或扩展详情、MCP 编辑、记忆或主动关心设置）；运行时上下文为只读卡片。「已选」仍按全局和本页去重后的合计显示。
  - 点行右侧的「配置」进入[设置页](../../web/src/PerceptionEditor.tsx)，面包屑追加当前页面名称；编辑页不显示单独的返回箭头、页面标题和共用项统计，点面包屑中的「感知范围」回到列表，返回后焦点回到该行的「配置」按钮。顶部搜索与总览分开，勾选状态筛选和类别下拉位于一行，类别下拉右侧依次是「仅用全局」（全局为「清空选择」）和「保存配置」；按勾选状态和类别筛选时保留草稿。返回放弃草稿，保存成功后回到列表。设置页从[现有能力目录](../../web/src/perceptionCatalog.ts)选择技能、内置工具、MCP 服务、扩展和上下文。全局预设「四格计划」内置技能和运行时上下文。页面展示额外关联，编辑时全局共用项只读。选择「仅用全局」并保存会清除本页关联。
  - [感知接口](../../cloudflare/src/perception.ts)通过 `GET /api/assistant/perception` 返回全部选择，`PUT` 传入 `scope` 和 `items` 仅更新一个范围。独立设置 `perception_scopes` 只保存条目标识，清空全局时保留空数组。[技能更名](../../cloudflare/migrations/0071_four_plans_skill.sql)只更新这项设置中已保存的内置技能标识，保留个人技能及其他关联。聊天和工具执行均不读取这项设置，[回归测试](../../cloudflare/test/perception.test.mjs)覆盖未关联技能的跨页调用。
  - [工作区提问栏](../../web/src/WorkspaceChatInput.tsx)发送时只用 `page` 标识位置。[应用](../../web/src/App.tsx)提供页面标识，[聊天子页](../../web/src/AiChatPage.tsx)细分「更多」标签、助手配置和多云日记。[直接发送](../../cloudflare/src/chatDirect.ts)接受该字段，[准备请求](../../cloudflare/src/aiChat.ts)只允许[页面目录](../../shared/productContext.ts)中的标识，缺省按聊天空间取名。用户发起的普通聊天和多云对话在允许结合上下文时将页面名和北京时间放在最后一个可裁剪的上下文块，不把这些字段写进用户消息。侧聊和定时任务不附加此块，也不提供 `four-plans` 技能。技能和操作仍取决于本轮实际提供的工具。见[工具测试](../../cloudflare/test/chat-tools.test.mjs)。
- [更多 → 能力 → Agent 循环](../../web/src/AgentLoopPanel.tsx)用[固定示例](../../web/src/agentLoopExamples.ts)展示[DSH 循环](#dsh-循环与扩展)。页面标识为 `agent-loop`，不显示分组搜索框。点节点可跳到示例中对应的步骤，播放时依次高亮进入当前节点的连线和节点，离开页面后停止。切换示例回到第一步。演示不请求模型、读取个人记录或运行工具。
  - 切到「真实回放」才挂载[会话选择器](../../web/src/AgentReplayPicker.tsx)，复用普通聊天的标题和正文搜索。选中会话再分页读取[已保存的轨迹](#普通聊天轨迹)，默认选择最新轮，加载更早轮次时保留选择。只为已完成的轮次请求会话详情，按回复 ID 关联正式消息。没有轨迹时只展示已有回复。切换轮次重置播放，刷新重新读取最新记录。
  - [回放步骤](../../web/src/agentReplay.ts)按记录顺序拆分主请求的上下文和模型输出。同一步的工具先列参数，再成组显示对应结果，不假定并发完成顺序。压缩、生成标题按保存位置插入，失败、重试、中断都保留。[上下文变化和调用清单](../../web/src/AgentReplayReport.tsx)可跳转到对应步骤，详情区分最近记录的声明、实际工具请求和工具返回。仅展示已记录的扩展，不读取当前配置来补历史，不执行工具或请求模型。
  - 点[接入位置标签](../../web/src/agentLoopPositions.ts)暂停播放，在[只读目录](../../web/src/AgentLoopCatalog.tsx)切换查看同类能力在上下文、执行和结果阶段的作用，关闭后保留步骤。[更多面板](../../web/src/ChatMorePanel.tsx)按需复用工具、技能和 MCP 的目录请求。内置工具可展开查看调用条件、参数和返回值。技能展示内置目录和用户技能摘要。MCP 展示已保存的服务、协议和授权工具名，不触发服务发现，也不将授权列表视作本轮可用工具。
  - 应用在准备上下文、执行前、展示结果和回复后分别处理压缩与多云记忆、重复检查、调用摘要和首轮标题。[循环外扩展](../../web/src/OutsideExtensions.tsx)在示例和真实回放中均可打开。打开时暂停主图，关闭后保留原步骤。弹窗复用[播放控件](../../web/src/LoopPlayback.tsx)，切换线路重置进度。实线按顺序展示主流程，虚线标出分支。弹窗不请求配置或个人数据，不将流程示意计入聊天轨迹。
  - [八条线路](../../web/src/outsideRoutes.ts)分别展示[主动关心](../../cloudflare/src/mascotSmallTalk.ts)、[两种日记摘录](diary.md#登录问候)、[写便签](scheduled-tasks.md#写便签)、[计划提醒和戒烟回访](reminders.md)及[清醒提醒和救急建议](quit.md)。主动关心先按权限取个人记录，再按开关取多云日记，按预算合入同一次请求。[定时入口](../../cloudflare/src/scheduledTasks.ts)并行检查飞书提醒、写便签和定时聊天。飞书两路并行，发送失败时计划提醒可释放领取后重试，戒烟回访保留领取标记。每条线路均可展开[实现片段](../../web/scripts/chatExtensionSource.ts)。
  - 「查阅技能」沿用[手册分章测试](../../cloudflare/test/ai-chat-skills.test.mjs)，先提供名称和描述，再分两次调用 `skill` 读取说明与计划章节。「查询计划」用模拟记录展示 `read_plans` 的声明、调用与结果。「直接回答」跳过工具分支。页面用[构建时截取的源码](../../web/scripts/chatExtensionSource.ts)说明上下文、技能、工具调度和停止条件。通用原理参见 [OpenAI 的循环说明](https://openai.com/index/unrolling-the-codex-agent-loop/)、[Agent Skills 规范](https://agentskills.io/specification#progressive-disclosure)、[DeepSeek 工具调用](https://api-docs.deepseek.com/zh-cn/guides/tool_calls/)和 [MCP 工具规范](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)。
- [更多 → 能力 → 运行时插件](../../web/src/RuntimePluginsPanel.tsx)列出聊天 Worker 的 [Cordis 宿主](../../cloudflare/src/chatSessions/host.ts)中的 DSH 插件，表格显示 [Cordis 运行时名](../../cloudflare/src/runtimePlugins.ts)、用途说明和启用开关。可开关的插件排在「可开关」分组，核心固定的插件排在下方「核心固定」分组。顶部搜索框左侧可按「全部」「可开关」「核心固定」筛选，按钮计数和筛选项随搜索变化，无匹配项的筛选项隐藏；选中块的浅色底横向滑动到新选项，开启「减少动态效果」时立即切换；窄屏下筛选与搜索在标签下方纵向排列。点击插件行打开详情弹窗，显示用途、Cordis 运行时名、npm 包名、包清单版本、控制方式、当前状态和开关；核心固定的插件开关保持开启且不可关闭。[目录](../../cloudflare/src/runtimePlugins.ts)只收录四格计划通过 `ctx.plugin(...)` 挂载的插件，模型请求重试 `llm-retry` 与 AgentLoop 等核心插件一样固定启用。`GET /api/chat/runtime-plugins` 返回目录中的插件及当前开关：固定插件按注册表确认已挂载；可选插件由 [RuntimePluginSwitches](../../cloudflare/src/runtimePlugins.ts) 管理挂载与卸载。可选的会话检查点、技能注册表和会话标题三个插件没有其他插件注入其服务，关闭时立即 dispose 对应 fiber，重新开启时按原配置重新挂载。开关保存在 `settings.runtime_plugin_modes`，下次重建宿主时按保存值跳过已关闭的插件。固定插件由系统管理，`PATCH /api/chat/runtime-plugins` 只接受 `{ name, enabled }` 并拒绝修改固定插件；成功返回更新后的列表，关闭的可选插件仍留在列表里以便再次开启。页面标识为 `runtime-plugins`，搜索匹配插件名、包名、版本和说明，请求失败时显示错误和重试，无匹配时显示空结果。感知范围的「更多」组也列出这个页面。见[运行时插件接口测试](../../cloudflare/test/runtime-plugins.test.mjs)与[面板测试](../../web/test/chat-catalog.test.mjs)。
- 「更多 → 插件 → 扩展」依次显示「用户扩展」和「系统扩展」，共用搜索框。两类功能都不注册为模型可选工具。
  - [扩展卡片](../../web/src/AiChatToolsPanel.tsx)在各自分组内等宽等高，随可用宽度排成三列、两列或单列。末行未排满或搜索后只剩一项时，卡片仍占一列。
  - 「用户扩展」下的[飞书机器人提醒](../../web/src/FeishuReminderExtension.tsx)卡片显示 `Webhook` 标签和配置状态。点击打开同名的[设置弹窗](reminders.md)。
  - 「用户扩展」下的[AI 戒烟劝告](../../web/src/QuitAdviceExtension.tsx)卡片使用[独立的戒烟设置接口](quit.md#戒烟劝告的模型与开关)，支持搜索、启停、测试生成和跳转到模型分配页。从戒烟页点「劝告设置」直接打开扩展标签。
  - 「用户扩展」下的[长期记忆和主动关心](../../web/src/MascotExtensions.tsx)使用助手设置接口。点击卡片打开同名弹窗。搜索可匹配已保存的记忆和话题，卡片不显示记忆和话题原文。
    - 手写记忆 `mascotMemory` 最多 1,000 个字符。清空后可撤销，确认遗忘只清除此字段。点「管理多云日记」打开日记页。
    - 主动关心的开关在卡片上，频率和话题在弹窗内。尝试开启时若没有可用的主动搭话模型，弹出模型分配提示，开关回到关闭状态，不提交设置。关闭时无需模型。开关和频率自动保存，性格停用主动搭话时仍显示原因。话题 `careTopics` 每行一个，最多 10 个，每个 1–24 个字符。设置后模型必须返回其中一个原名才能发起关心。
    - 记忆和话题需手动保存，保存失败保留草稿。关闭弹窗后重新打开显示已保存的内容。
  - 「系统扩展」下的「多云日记」和「我的日记」各有一张 `Context` 卡片，显示[发送范围](diary.md#登录问候)和独立开关，通过[助手设置](../../cloudflare/src/assistant.ts)自动保存。「多云日记」沿用 `careDiary`，默认开启。「我的日记」沿用 `carePersonalDiary`，默认关闭。未授权 `personalDiaryAccess` 时显示原因并禁止开启，撤销授权也会关闭此开关。读取设置时忽略旧的计划来源开关，下次保存时清除。工具目录不返回关心条目，旧条目标识也不能再更新。
  - 「系统扩展」下的聊天扩展（上下文自动压缩、重复调用保护、工具调用摘要）始终启用，详情只读，不提供模型选择或提示词编辑。
  - 聊天扩展的[详情](../../web/src/AiChatToolsPanel.tsx)和[原理](../../web/src/ChatExtensionPrinciple.tsx)通过 [PrincipleModal](../../web/src/ChatPrinciple.tsx) 在同一个[固定高度弹窗](README.md#弹窗尺寸)中切换，标题始终为扩展名称。「原理」和「返回」在关闭按钮左侧等宽切换，均为纯文字。两页正文独立滚动。查看原理时隐藏详情，点「返回」或按 Esc（[Modal](../../web/src/Modal.tsx) 的 `onEscapeKey`）回到详情，保留滚动位置。点「×」或遮罩直接关闭弹窗。
  - [Vite 配置](../../web/vite.config.ts)通过 [chatExtensionSource](../../web/scripts/chatExtensionSource.ts) 在构建时按代码定位前端、Worker、共享模块及已安装的 DSH 源码节选。每步「源码」展示阅读提示、文件、行号和对应片段。窗口与阈值使用当前所选模型和工具接口返回的默认值。打开原理页无需读取会话内容、调用模型或执行工具。
  - [上下文自动压缩](../../cloudflare/src/chatCompaction.ts)（`compact_context`）始终启用。详情只读。详情和原理使用当前聊天模型的窗口、最大输入、阈值和保留目标，原理逐步展示用量判断、原文切分和增量摘要。可在个人设置的「模型分配」中单独指定摘要模型，未指定时使用全局默认，两者都未设置时沿用当前会话模型。扩展接口保持只读。每批轨迹记录触发条件、本批消息或片段数、计划保留的原文条数，以及实际请求和结果。
  - [工具调用摘要](../../web/src/ChatToolSummary.tsx)（`tool_summary`）始终启用。它是普通聊天的展示功能，原理页用固定的附件调用演示分组和状态，复用对话中的组件。查看示例和源码不读取个人轨迹。
  - [重复调用保护](../../cloudflare/src/agent/tools.ts)（`watchdog`）始终启用，详情只读。原理页展示 DSH 工具循环和超时设置，用两次字段顺序不同的 `read_history` 请求说明参数比较、失败重试、结果复查和停止条件。[聊天模型](../../cloudflare/src/chatModel.ts)指定可复查的工具。
- [MCP 配置页](../../web/src/McpConfigPanel.tsx)通过 `GET /api/settings/mcp` 读取配置，通过 `PUT /api/settings/mcp` 写入 [mcp_config](../../cloudflare/src/mcpConfig.ts)。[服务卡片](../../web/src/McpServerCard.tsx)显示名称、协议、描述和工具总数，开关单独保存。服务列表按可用宽度显示一至三列。末行和搜索结果中的卡片保持列宽，只有一个服务时也不拉伸。保存失败时开关保持原值，弹窗保留输入供重试。
  - [Host 授权](../OPEN-ARTIFACTS-HOST.md#聊天改写与授权)使用 MCP SDK 的 OAuth 2.1 PKCE 流程。[迁移 0075](../../cloudflare/migrations/0075_mcp_oauth.sql)按用户和服务保存授权，和工具勾选分开。配置 `auth: oauth` 时不能同时设置静态请求头。授权回调、刷新、失效和配置变更见[授权测试](../../cloudflare/test/mcp-oauth.test.mjs)。
  - 新建、编辑和批量编辑共用系统扩展的 [PrincipleModal](../../web/src/ChatPrinciple.tsx)。默认显示配置，标题栏的「原理」切换到 [MCP 原理](../../web/src/McpPrinciple.tsx)，用固定天气示例解释工具发现、授权、模型收到的声明和远程调用。每步可展开构建时提取的[源码和行号](../../web/scripts/chatExtensionSource.ts)。示例不读取实际配置，切换页面不保存、不重新抓取工具、不调用模型。点「返回」或按 Esc 回到原来的滚动位置，保留草稿、校验提示、搜索词和勾选。点「×」或遮罩直接关闭。
  - 页头「连接 MCP」和服务卡片共用[服务编辑器](../../web/src/McpServerEditor.tsx)，依次展示名称、描述、单个服务的 JSON 配置和工具列表。[紧凑标题栏](../../web/src/ai-chat.css)在配置和原理页保持等高，给正文留出更多空间。新增时标识不能与已有服务重复，编辑时标识固定。名称默认使用 `mcpServers` 的键，修改显示名保留工具标识和授权。可选字段 `displayName` 和 `description` 随配置保存，供卡片展示和搜索。工具读取失败时仍可编辑并保存服务。
  - 「批量编辑」打开[完整 JSON 编辑器](../../web/src/McpJsonEditor.tsx)，可增删服务或修改标识。两个 JSON 框和发现请求都[只包含连接信息](../../web/src/mcpConnections.ts)。保存时按服务标识保留显示信息，连接不变时保留勾选。单项保存保留其他服务和当前 HTTP 服务的停用状态。地址、协议或请求头改变后丢弃旧授权。新增或更换启用中的 HTTP 连接后，弹窗继续显示该服务并抓取工具。
  - 进入 MCP 页、保存完整配置或改变启停状态时，页面通过 `POST /api/settings/mcp/discover` 读取已启用的 Streamable HTTP 服务。详情中的「抓取工具」、失败后重试和单独保存连接只刷新当前服务，保留其他服务的结果。「抓取工具」保留搜索和待保存的勾选，即使新清单不再匹配外层搜索词，详情仍保持打开。[discoverMcpTools](../../cloudflare/src/mcpTools.ts) 读取并合并 `tools/list` 分页，随后关闭会话。发现过程不调用工具、不写库。SSE 和 stdio 仅保存配置。
  - [工具列表](../../web/src/McpToolPicker.tsx)显示工具名称、说明和勾选状态。按工具搜索命中的卡片保留总数，详情带入搜索词。搜索和勾选不会重新连接。「保存」一起提交当前服务的信息和授权变更，取消或关闭则放弃未保存的修改。已下架或改为可写的工具可在详情中移除授权。[聊天运行时](../../cloudflare/src/mcpTools.ts)只连接已启用且有授权的服务，实时清单与[有效授权](../../shared/mcpConfig.mts)取交集，并排除标明 `readOnlyHint: false` 的工具。
- [个人技能](../../cloudflare/src/aiChatSkills.ts) 通过 `PATCH /api/chat/skills` 更新单项开关。[迁移 0034](../../cloudflare/migrations/0034_ai_chat_skill_enabled.sql) 将已有技能保留为启用，同名导入保留当前值。只有已启用且能放入预算的元数据会进入目录。`skill` 只接受本轮目录中的名称，读取正文时再次检查启用状态。
  - [技能页](../../web/src/AiChatSkillsPanel.tsx)按「用户技能」「内置技能」分组。导入、创建和市场入口固定在页头。用户技能可编辑和启停，用户列表为空、加载中或请求失败时仍显示内置技能。内置技能包括「四格计划」和四项办公技能。技能页和感知范围共用[技能卡片](../../web/src/SkillCards.tsx)，用户技能和内置技能的类型标签统一显示 `Skill`。点击任一内置技能打开只读详情。两组共用搜索框，按分组、名称、标识和描述筛选。与 [MCP 服务](../../web/src/McpConfigPanel.tsx)共用[卡片网格](../../web/src/ai-chat.css)，按可用宽度显示三列、两列或一列。
  - 进入[技能市场](../../web/src/SkillDiscovery.tsx)后，市场搜索替代本地筛选，已添加技能的筛选词不外发。前端按来源并行请求 `GET /api/chat/skills/discover`，按各自顺序[交错合并并按来源链接去重](../../web/src/skillMarket.ts)。单个来源失败可单独重试。切换来源、提交搜索或更换榜单后取消旧列表请求。浏览器可私有缓存列表 60 秒。
  - [Worker](../../cloudflare/src/skillMarket.ts) 在登录校验后按 `source` 请求公开目录。ClawHub 使用[官方接口](https://docs.openclaw.ai/clawhub/http-api)，保留非可疑条目，按分类、排序和游标翻页。skills.sh 使用官网公开的 `/api/skills/{view}/{page}` 和 `/api/search`，按页读取热门榜和趋势榜。关键词搜索分别请求最多 60 和 100 条。GitHub 通过公开仓库的文件树列出技能，前端筛选当前仓库，粘贴文件链接时直接定位文件。市场按需展示后续结果，部分常用技能有本地中文简介。
  - [在线预览](../../cloudflare/src/skillMarket.ts)通过 `GET /api/chat/skills/preview` 按 [SkillReference](../../shared/contracts.ts) 下载 ClawHub 指定作者的技能 ZIP，或从 GitHub 仓库归档中只解压所选 `SKILL.md` 所在目录。skills.sh 的 GitHub 条目先定位唯一目录，再校验 YAML 名称。独立站条目链接至详情页。外部请求不带用户凭据，不跟随重定向。GitHub 仓库归档超过 24 MB 时，可单独上传技能目录。
  - [本地预览](../../web/src/AiChatSkillsPanel.tsx)将选中的文件夹在浏览器打包，和 ZIP、单个 Markdown 一样通过 `POST /api/chat/skills/preview` 读取。[预览接口](../../cloudflare/src/routes/skills.ts)按 `Content-Type` 识别 `application/zip`，忽略大小写和附加参数。[技能包解析](../../cloudflare/src/skillPackage.ts)检查相对路径、唯一的 `SKILL.md`、大小和非空正文，使用 [Cloudflare Agents SDK](https://developers.cloudflare.com/agents/skills/) 的 `parseSkill` 校验 YAML。包内最多 256 个文件，每个不超过 1 MB，解压后合计不超过 6 MB，本地 ZIP 与 ClawHub 归档上限 6.5 MB。按 [Agent Skills 客户端指南](https://agentskills.io/client-implementation/adding-skills-support)对原目录和 `name` 不一致的情况给出提示，以 `name` 为导出目录。保留 YAML 原文和扩展字段。
  - 创建、编辑用户技能和查看内置技能共用[技能编辑器](../../web/src/SkillEditor.tsx)。[文件树](../../web/src/SkillFileTree.tsx)按上级目录分组，`SKILL.md` 置顶。展开、收起和选中目录是独立操作。新增或移动到折叠目录的文件会自动显示。编辑区顶部可返回上级，编辑用户技能时路径旁的「…」提供重命名、移动、替换文本和删除操作。
  - 打开内置技能才向[技能接口](../../cloudflare/src/routes/skills.ts)请求 `GET /api/chat/skills/builtin?name=…`，无需配置执行沙盒。接口按内置名称返回含 YAML 的 `SKILL.md` 和附件，不读取同名个人技能。文件树可选中文件，CodeMirror 只读，隐藏编辑、上传和保存操作。「四格计划」可在技能文件与[使用手册](../../web/src/ProductManualReader.tsx)间切换，手册使用同一包内的章节。见[技能包测试](../../cloudflare/test/skill-package.test.mjs)和[感知卡片测试](../../web/test/perception-cards.test.mjs)。
  - [文本编辑区](../../web/src/SkillSourceEditor.tsx)按需加载 CodeMirror，显示行号、自动折行并按文件名加载语法。Markdown 可同时高亮 YAML 头部。未知格式按纯文本编辑，二进制附件单独预览和替换。[草稿](../../web/src/skillFiles.ts)保留 `SKILL.md` 全文、UTF-8 文本与二进制附件，空目录只存在于草稿。关闭未保存的编辑需确认，ZIP 始终下载已保存版本。
  - [技能导入预览](../../web/src/SkillPreview.tsx)用纯文本显示文件，提示兼容性、脚本限制、工具声明与同名覆盖。搜索、预览、取消和读取失败不写库。`PUT /api/chat/skills` 重新校验正文和附件。新建包传 `originalName: null`，编辑传原技能名，修改 `SKILL.md` 的 `name` 即可改名。新建或改名遇到重名返回 409，原技能已不存在时编辑返回 404，均保留草稿。只有确认导入时省略该字段，允许整包覆盖同名技能。
  - 仅在改名保存时，[validateFiles](../../cloudflare/src/skillPackage.ts)同步更新本次提交的 UTF-8 文本附件中的完整技能名，包括 `$技能名`、技能路径、配置字段、引号或反引号中的名称。带连字符的独立名称也会更新，普通单词需要明确的引用标记。保留文件路径、二进制附件和手写的 `SKILL.md` 正文。按更新后的内容校验单文件与整包大小，超限时整次保存失败。
  - [saveSkill](../../cloudflare/src/aiChatSkills.ts)将包内附件写入私有 R2，技能指令和附件索引在同一 D1 批次保存。改名时先按原记录的启停状态写入新名称，成功后删除旧记录并通过[附件外键](../../cloudflare/migrations/0043_ai_chat_skill_files.sql)级联清除旧文件，再按新名称写入草稿中的附件。同名编辑和导入覆盖也保留启停状态。保存成功后[技能列表](../../web/src/AiChatSkillsPanel.tsx)移除旧名称并展示新卡片。`GET /api/chat/skills/package?name=...` 读取已保存的完整包，加 `download=1` 导出 ZIP。
  - 允许结合上下文的普通聊天和多云主对话通过 [prepareChatSkills](../../cloudflare/src/aiChatSkills.ts) 提供只读内置技能 [four-plans](../../cloudflare/skills/four-plans/SKILL.md)。助手按主题查阅产品用法、配置和排障说明，结合本轮工具区分可直接执行、需确认和只能指导的操作。先为原有办公和个人技能分配目录预算。产品技能的章节索引能在一次技能读取预算内完整返回且目录有空间时，才追加其名称与描述，避免小窗口无法保留业务工具的返回内容。`skill` 读取说明或按 `path` 读取一个章节，沿用本轮工具和分页预算。模型拒绝工具时重试不带技能目录。系统技能不写入个人技能表，不可挂载到执行沙盒。创建、导入和改名不能占用该名称。同名旧记录仍可在个人技能页改名，改名前不向模型提供。
  - 前端和 [Worker](../../cloudflare/src/productSkill.ts) 共用 [references](../../cloudflare/skills/four-plans/references/) 中的 Markdown 文件。修改产品入口、操作步骤或权限时同步核对对应章节。新增主题时，更新 SKILL.md 的路径和 Worker 的导入表。首行一级标题用作前端选择项。[技能测试](../../cloudflare/test/ai-chat-skills.test.mjs)核对目录路径和逐篇读取结果。
  - 绑定沙盒的普通聊天随附 [Anthropic 官方四个办公技能](../../cloudflare/office/README.md)。[内置目录](../../shared/systemSkills.ts)只向模型提供 office-docx、office-pptx、office-xlsx、office-pdf 的名称和简短说明。已启用的同名个人技能优先。首次访问才[解压相应 ZIP](../../cloudflare/src/officeSkills.ts)，执行时挂载全部脚本、规范与许可证。普通聊天不发送正文或资源清单。
  - [技能加载](../../cloudflare/src/aiChatSkills.ts)在首次访问个人技能时从 D1 读取指令和索引，从 R2 加载包内附件，用 `agents/skills` 的 `manifest` 和 `loadSkillCatalog` 建立本轮目录。模型调用 `skill` 时，`activate` 返回正文和附件路径，主说明用 DSH 的 `renderSkillContent` 包装成 `skill_content` 块，参考文件按 `path` 读取原文，长文按 `offset` 续读。启用执行工具时，应用在返回的技能正文末尾补充本轮的沙盒能力，避免沿用旧的只读环境说明。保存和执行时仍使用原包。指定相对路径后通过 `readResource` 读取文本，支持视觉的模型也能读取 PNG、JPEG。每次读取和执行前检查技能启用状态。模型不能自主调用声明了 `disable-model-invocation` 的技能，`allowed-tools` 不改变工具权限。
  - 长技能正文和文本资源按输入预算分页，模型可用 `offset` 续读或跳转到标题所在的字符位置。工具返回后如移除旧对话仍不足，[上下文处理](../../cloudflare/src/agent/context.ts)只在发往模型的请求中收起早先的技能文本，保留工具调用配对及最新结果。
  - 仅绑定 `SKILL_SANDBOX` 的普通交互聊天提供 [run_skill](../../cloudflare/src/skillSandbox.ts)。未安装技能也可直接运行。指定 `name` 时必须在本轮先通过 `skill` 读取该技能的 `SKILL.md`，运行前再次确认技能仍启用。
  - [执行工具](../../cloudflare/src/skillSandbox.ts)提交本轮任务、选择的文件和已激活的技能包。仅当模型传入 `webUrl` 时，先用独立的京东云 Chromium 容器抓取单个公网 HTTPS 站点，收回联网通道。再在全新的断网容器内由官方 aiod 把可选的 `page.html`、`page.png`、技能包、`inputs` 二进制原件与 `files` 中的 UTF-8 文件写入 `/workspace`，通过 Bash 接口依次执行逐参数转义的 `commands` 数组，只读取 `outputs` 中列出的文件。传空列表可以只检查。命令和返回日志均不按条数限制。单次执行共用 90 秒，仍限制单条日志长度和响应总大小。每条命令的合并 stdout/stderr 重定向到容器内临时文件，执行后删除。结束后销毁容器。通过 `keep` 暂存的文件仅本轮可用，视觉模型可接收其中的 PNG/JPEG 缩略图。单次暂存与交付合计最多 8 个文件、6 MB，未列出的脚本不会保留。命令报错或只检查不交付时，工具结果会提醒模型本次工作目录已销毁。
  - 单条命令的输出超过 2,000 字节时，`log` 或错误文本只包含前 2,000 字节，并附「显示前 2,000 字节 / 共 N 字节」与完整输出的去向。每次请求附带剩余输出保存额度（`spill`：字节数、文件数、起始编号）；runner 把完整输出作为 `spills` 返回，超出剩余字节时只保存前缀并标注，额度用完后标注未保存。主站校验文件名、顺序、数量、大小和预算后按任务推进累计，每次回复最多 8 个、合计 1 MiB，写入[会话输出文件表](../../cloudflare/migrations/0079_chat_spills.sql)（R2 存放对象）。输出文件不计入交付文件额度，随交付链接一起出现在回复末尾和摘要输出中，可单个下载或随「全部下载」ZIP 打包；随消息和会话级联删除。旧版请求不带 `spill` 时 runner 保持 64 KiB 上限和旧响应结构。
  - 本轮 `inputs` 按名优先取暂存、已交付的文件和本轮已保存的输出文件，否则在执行时读取[本会话最新同名文件](../../cloudflare/src/chatArtifacts.ts)（先交付文件，再输出文件）。指定 `messageId` 则直接读取对应回复的最新版，禁止跨会话。系统只提供最近 8 个交付文件的名称和消息 ID。跨轮续改写入新的助手回复，旧回复保留用户保存的内容。文件名和正文仅为数据。
  - 本地和生产环境的 `SKILL_SANDBOX` 都连接[私有 Worker](../../cloudflare/src/skillGateway.ts)。它只向固定的 VPC 服务路径添加任务密钥，借助 Tunnel 到达[京东云](../../sandbox/README.md)。[执行脚本](../../sandbox/runner.py)按请求顺序返回文件内容和有限的命令日志。应用用 `@cfworker/json-schema` 校验返回结构，核对数量与每个文件的大小，按原请求命名。服务不可用、任务失败或文件不完整时，工具报告错误，本次调用不发布文件。
  - [本地配置](../../cloudflare/wrangler.jsonc)仅对该服务设置 `remote: true`。Wrangler 通过[远程绑定](https://developers.cloudflare.com/workers/local-development/#remote-bindings)调用线上私有 Worker，应用和 D1 留在本机。两端共用一个执行名额和相同的超时、文件限制。
  - [镜像](../../cloudflare/Dockerfile)预装 Node.js、docx、PptxGenJS、Python 文档库、Bash、LibreOffice、Poppler、Chromium 和中文字体。生成 Word、PPT、Excel，转换 PDF 或用模板制作 PNG 都走同一套命令和文件接口。[发布工具](../../sandbox/deploy.py)在构建机按镜像输入复用 BuildKit 缓存，按京东云已有内容摘要补齐缺失层。[切换脚本](../../sandbox/activate.sh)将镜像 ID 和执行脚本绑定为一版，等待当前任务结束后切换，执行包含官方 Excel 公式重算的自检。配置见[部署说明](../CLOUDFLARE.md#聊天技能沙盒)。
  - 只交付成功调用中指定的文件。每条回复最多 8 个，单文件最多 1 MB，合计不超过 6 MB。先写入私有 R2，对象键和大小再与助手回复在同一 D1 批次写入[交付文件表](../../cloudflare/migrations/0069_chat_artifacts.sql)。服务端在回复末尾附上[下载链接](../../cloudflare/src/chatArtifacts.ts)（完整输出文件排在交付文件之后并共用去重与 ZIP 逻辑），登录后通过 `GET /api/chat/artifacts/:id/:name` 下载单个文件，省略文件名则把交付文件和完整输出一起打包为 ZIP。工具说明告知模型无需压缩脚本。同一条回复中成功交付的文件按文件名去重，合计达到两个时，工具结果提示模型系统会自动附加「打包下载 ZIP」链接。删除消息或会话会级联删除文件。
  - 普通聊天[文件面板](../../web/src/chatFiles/ChatFiles.tsx)按[回复 ID、文件名和下载地址](../../web/src/chatFiles/artifacts.ts)识别交付文件。点消息链接或摘要中的输出文件打开对应 DockKit 标签，重复打开时定位到现有标签。下载链接跟随当前预览版本。仅请求选中的文件并动态导入对应 Extend Word、Excel、PowerPoint 组件或 PDF.js。窄屏覆盖对话，关闭后返回原位置。PPTX、PDF 只读，DOCX、XLSX 默认预览，点击编辑后可修改。取消时重新载入原字节，保存失败保留当前编辑器。
  - 登录后通过 [PUT /api/chat/artifacts/:id/:name](../../cloudflare/src/routes/chat.ts) 提交 DOCX 或 XLSX 原始字节。[保存逻辑](../../cloudflare/src/chatArtifacts.ts)检查文件大小、Office 包目录与后缀，限同一条助手消息已有文件及原合计大小上限。成功后单文件和 ZIP 均读取最新内容，旧版本可只读查看和下载，不改历史对话或同组其他文件。下次模型请求该文件时读取保存后的字节，无需重新上传。
- [角色页](../../web/src/AiChatRolesPanel.tsx) 通过 `PATCH /api/chat/roles/:id` 单独更新 `enabled`。[迁移 0035](../../cloudflare/migrations/0035_ai_chat_role_enabled.sql) 默认开启已有和新建角色。停用后仍能编辑，保存内容不改变开关。[角色选项](../../web/src/aiChatRoles.ts) 仅为已保存的选择保留停用标记，不能再选用。Worker 拒绝显式指定已停用的角色，保留设置和历史会话中的角色 ID。普通聊天、多云对话和[主动搭话](../../cloudflare/src/mascotSmallTalk.ts) 跳过已停用角色的身份与指令，重新启用后恢复。全部关闭也可继续聊天。

## 回复何时生效

1. [聊天接口](../../cloudflare/src/routes/chat.ts)中直接发送的 `/send` 默认返回 JSON。普通聊天页使用下文的后台任务。客户端同时指定 JSON 和 NDJSON 时，按 `Accept` 的权重选择，忽略权重为零的项。只有选中的 `application/x-ndjson` 带有 `trajectory=1` 时才推送轨迹事件。请求 NDJSON 时，[streamAiChatSend](../../cloudflare/src/chatDirect.ts) 在首个事件前保留 HTTP 错误。开始传输后，前端 `readChatStream` 逐段显示 `delta`，收到 `done` 才确认成功，收到 `error` 或提前断流则报错。Worker 对每条模型消息只补发尚未推送的结尾。工具调用前的开场白不能代替最终答案，最后一条回复为空时返回 `ai_empty`，本轮消息和摘要进度都不写入。
2. 生成成功后，Worker 批量写入会话、适用的摘要进度和本轮消息。若有主动开场，连同开场一起保存。传入的 `requestId` 作为回复 ID，避免重试重复写入。已保存的多云开场可由 `completedOpening` 取回。
3. 聊天页停止生成时，`cancelAiChatSend` 用请求 ID 记录取消。取消先完成则迟到回复不能写入。回复已保存时取消接口返回 409，前端保留已完成的发送结果。

## 普通聊天轨迹

[轨迹视图](../../web/src/trajectory/TrajectoryView.tsx)仅在搜索词非空时创建全文索引。搜索期间运行中的轨迹每三秒更新索引，清空搜索时释放索引并停止更新。

[还原计划](../AI-CHAT-TRAJECTORY-PLAN.md)记录 Harness 参考实现和验收样本。四格计划使用 DSH AgentLoop，轨迹是普通会话的只读视图。定时普通聊天走同一保存路径。多云和看板不采集。轨迹采集不会额外调用模型。

- [共享契约](../../shared/trajectory.ts)用回复 ID 标识一轮，用稳定记录 ID 区分步骤和工具。普通聊天前端请求 `Accept: application/x-ndjson; trajectory=1`，由 [Worker](../../cloudflare/src/routes/chat.ts) 交错发送有序的 `trajectory`、正文 `delta` 和终态 `done` 或 `error`。轨迹也会提交 HTTP 响应头。无该参数的请求保留原格式。
- [DSH 循环](../../cloudflare/src/agent/loop.ts)在每个模型请求开始时通知[采集器](../../cloudflare/src/chatTrajectory.ts)，按助手增量、定稿和工具执行事件更新记录。工具按本步调用 ID 配对。纯文本与工具请求均从 [SDK 事件](../../cloudflare/src/agent/stream.ts)获取公开思考。首 token 包括正文、可见思考、工具名或参数，和整轮首段正文的 `firstTextMs` 分开。用量中的推理属于输出。工具被拒后的纯文本重试保留失败步骤。
- 新轨迹在每次主请求开始时对[处理后的消息](../../cloudflare/src/agent/context.ts)记录 `inputContext`。统计最后一条用户消息之前的非系统消息数、本轮工具结果数（含错误）、已折叠的技能页数和系统文本长度（UTF-16 代码单元）。界面用模型上报的输入用量（含缓存）另算 Token 变化。完整系统提示、历史正文和 Skill 目录不按步保存，展示的工具文本也可能经过裁剪。[重复检查](../../cloudflare/src/agent/tools.ts)在工具记录中写入 `watchdog`，区分通过、拦截和复查结果相同。两项字段均可缺省，旧记录不回填，缺失值不按零计算。
- 历史压缩使用独立的「扩展」时间线；旧记录中由自研 `generate_title` 产生的标题调用仍按原格式显示。工具栏的「扩展」统一展开或收起模型行，每个扩展的箭头可单独操作。模型行和扩展行对应同一次请求，计时和用量只统计一次。点击任一行可查看触发条件、实际系统提示词、输入、输出、白名单参数、用量、计时与失败原因。按记录快照回放，旧记录缺失的字段显示未记录。官方标题生成器的请求和结果记录在 DSH 会话日志的 `session/title-llm-request` 与 `session/title` 事件中，不写入 D1 轨迹。
- [迁移 0044](../../cloudflare/migrations/0044_ai_chat_trajectories.sql)新增按轮保存的快照。[发送与历史](../../cloudflare/src/aiChat.ts)把成功快照放在同一 D1 批次的消息写入之后，同时检查本批新增用户 ID 和回复 ID。已有会话失败或取消时，单独保存无回复引用的终止记录，不写正式消息或推进摘要。普通聊天页已受理的首轮也有会话 ID，可保存终止记录。直接发送的 `/send` 仍按原连接处理断流。
- `GET /api/chat/sessions/:id/trajectory?before=…` 仅允许访问当前用户的普通会话。每页最多 12 轮，按时间、成功或未提交标记、行号倒序取页，返回时改为正序。旧回复的空记录由前端关联已有问答，不推算工具和时间。删除会话级联清理。普通会话详情只提取公开思考和工具摘要需要的字段，不返回完整轨迹、工具参数和结果。
- 主对话仅发送角色指令、工具目录、调用时定义、参数、展示文本和白名单模型选项。扩展另外保存本次提示词与输入。不序列化连接、主对话完整系统提示或供应商请求。JSON 按敏感字段名遮盖，不能保证识别自由文本中的秘密。公开思考在流式传输、最终消息和历史轨迹中均不截断。其他轨迹长文本与 JSON 通常限 24000 字符，MCP 保留送给模型的展示文本上限 16000 字符。成功 MCP 结构化结果仅发给实时客户端，[当前会话内存](../../web/src/trajectory/stream.ts)最多保留 1000 项。
- [聊天页](../../web/src/AiChatPage.tsx)在发送时建立本地用户行，首次打开才加载[轨迹视图](../../web/src/trajectory/TrajectoryView.tsx)。[投影](../../web/src/trajectory/layout.ts)按轮去重，已保存的轮次按服务端顺序排列，同一轮的实时记录在原位置更新。合并相同角色与工具目录，默认取末尾 50 个历史节点，实时增量沿用行键。搜索使用当前窗口，折叠不改变[时间线](../../web/src/trajectory/timeline.ts)的时间域。[事件表](../../web/src/trajectory/TrajectoryTable.tsx)有更早记录或超过 100 行时启用虚拟化，输入栏实测高度决定表与[详情](../../web/src/trajectory/Inspector.tsx)的底部留白。详情中的原始文本、参数和结果始终自动换行，复制时保留原文；失败的工具调用还在概述中显示事件记录的错误名和错误码（例如 `ToolArgsError` / `INVALID_ARGS`），没有结果文本时以 `错误名: 错误码` 回退。时间线和样式改编自 Harness 0.3.0-rc.1，见 [MIT 许可](../../web/public/deepseek-trajectory-LICENSE.txt)。

[前端测试](../../web/test/trajectory.test.mjs)覆盖投影、折叠、分页、旧记录和流式帧。[Worker 测试](../../cloudflare/test/chat-trajectory.test.mjs)覆盖迁移、鉴权、同时间翻页、并行工具、显式取消、断流与级联删除。另见 [MCP](../../cloudflare/test/mcp-chat.test.mjs)、[标题](../../cloudflare/test/chat-title.test.mjs)、[压缩](../../cloudflare/test/ai-chat.test.mjs)与[定时聊天](../../cloudflare/test/scheduled-chats.test.mjs)。

## 流式显示

### 普通聊天的后台任务

[聊天页](../../web/src/AiChatPage.tsx)使用 DSH 会话订阅、[聊天接口](../../cloudflare/src/chatHost.ts)和[共享事件类型](../../shared/chatRuns.ts)。[Wrangler](../../cloudflare/wrangler.jsonc) 的 `chat-runs-v1` 迁移创建 SQLite Durable Object，开发和生产均绑定 `CHAT_RUNS`。[入口](../../cloudflare/src/index.ts)保留部署名 `ChatRuns`，使已有的 DSH 事件、文件和分支仍使用原存储。请求由 ChatHost 的 Hono 路由分发，生成与排队交给 DSH。沿用当前单用户登录校验，所有设备经 Worker 访问同一用户实例。多云对话和看板气泡沿用直接发送。

ChatHost 是 Durable Object 的 HTTP 和存储入口，持有账号的 DSH 宿主和浏览器连接。`admissions` 合并首次受理前的同 ID 请求，并防止与直接发送冲突。`writers` 在上传、打开会话、提交 D1 到释放句柄期间保护同一会话的写入，覆盖直接发送和删除操作。生成中的写入者还提供取消信号、实时轨迹和未结束的上传。Agent 的活动状态、模型选择和待发消息分别由 DSH 的 `agent.status`、`agent.model` 和 Inbox 提供。浏览器的业务回执另行记录 D1 是否已提交。

1. `POST /api/chat/runs` 使用客户端生成的请求 ID。服务端先校验输入、模型和权限，打开 DSH 会话并完成附件校验后，才为新对话写入临时标题并返回会话 ID。同一请求重复提交只返回原任务。同一会话已有任务时返回 409，不同会话独立执行。DSH 驱动模型和工具，四格计划保存文件并生成标题，最终标题只替换未被重命名的临时标题。[保存回复](../../cloudflare/src/aiChat.ts)时分别核对角色、供应商和模型组合、个人上下文开关，保留生成期间已修改的会话设置。
2. [客户端](../../web/src/chatRuns.ts)在当前标签页按用户名记住请求 ID，受理后替换为会话 ID。刷新时先查询任务再读 D1 历史，按回复 ID 去重。切换会话、关页、断网只断开订阅。服务端通过 `waitUntil` 持有生成过程，包括模型与沙盒调用。
3. [会话订阅](../../web/src/chatPlugins/observe.ts)从 `session/control` 获取会话和运行状态，从 `session/follow` 读取历史与实时正文。按[请求标识](../../shared/chatRuns.ts)选中当前请求，优先读取 `user/message` 的 `source.rpcId`，缺省时使用消息 ID。模型消息落盘时用正式文本替换实时片段。切换会话时释放引用，重连由官方客户端恢复。普通聊天和侧聊不再维护独立的 NDJSON 回放接口或字节缓存。
4. 同一网关的 `$events` 转发 `chat/run` 业务事件，包括轨迹、任务受理与提交结果、下一轮回执、看板操作和已读通知。开始跟随、连接恢复或运行转为空闲时，[客户端](../../web/src/chatRuns.ts)按需读 `GET /api/chat/runs/:id?trace=1`，按序号合并快照与接收中的轨迹增量。DSH 空闲不代表 D1 提交成功。完成后按消息 ID 从 D1 读回正式回复、文件和草案状态。
5. [侧栏](../../web/src/useChatRuns.ts)初次打开、重新可见、联网和会话删除时用 `GET /api/chat/runs` 对齐运行中或未读的任务。平时按事件更新，无定时轮询。首轮受理回执未知时仍按原请求 ID 查找，会话确认后保留用户在等待期间修改的选项。看见结果后用 `POST /api/chat/runs/:id/seen` 标记最新结果已读。较早的回执不会清除新结果的未读标记。
6. 只有主动停止才 `DELETE /api/chat/runs/:id`，先写入 D1 取消标记再终止生成。运行中禁止删除会话，删除空闲会话时清理任务与快照。[回执存储](../../cloudflare/src/chatSessions/receipts.ts)用 D1 的助手消息 ID 确认成功和去重，列表按需从 D1 读取会话摘要。Durable Object 的同步 KV 每个会话仅保留一条 `chat:last:` 记录，含最新状态、未读标记和失败或中断的请求 ID。尚无正式回复的请求按 ID 保留 `chat:draft:` 快照。运行时复用[轨迹采集器](../../cloudflare/src/chatTrajectory.ts)的记录，收到事件时约每 3 秒及工具状态变化时保存中断快照，包含问题、已收正文、公开思考和工具摘要。成功后清空快照。实例重建时核对 D1 回复 ID，未提交的任务保留最近快照并标为中断，不自动重跑工具。新实例不建 `runs` 表。已有实例只在首次打开时读取旧表，把每个会话的最后一条回执和未提交的快照写入 KV。旧表不再接收新数据，用户删除会话时一并清理对应的旧记录。

**普通聊天的排队追问**

- [聊天页](../../web/src/AiChatPage.tsx)在普通聊天受理后开放模型和思考强度选择。保存模型、提交队列操作、停止生成或加载会话期间暂时禁用，保存结束后重新检查接续任务。切换模型只更新会话选择，不改变当前回复和已排队的追问。见[输入栏排队测试](../../web/test/chat-queue.test.mjs)。
- [追问提交](../../web/src/chatRuns.ts)随文字或附件传入 `providerId`、`model` 和可选的 `reasoningEffort`。若请求同时省略供应商和模型，入队时读取会话选择。每条待发消息独立保存选型，编辑文字、自动接续和手动恢复均沿用入队时的设置。[轮次准备](../../cloudflare/src/aiChat.ts)和[模型注册](../../cloudflare/src/chatSessions/reply.ts)使用该条消息的模型。历史回复记录实际模型，任务回执和会话保存保留会话当前选择。若原供应商已移除，队列暂停，恢复供应商后可继续发送。见[后台连续生成测试](../../cloudflare/test/chat-runs.test.mjs)。
- [队列接口](../../cloudflare/src/chatSessions/changeQueue.ts)通过[收件箱操作](../../cloudflare/src/chatSessions/queue.ts)使用 DSH 的 `inbox.nextTurn` 作为唯一待发记录。[输入框](../../web/src/ChatQueue.tsx)订阅 Inbox 的 `next-turn` 投影，按目标会话过滤，使用[共享转换](../../shared/chatRuns.ts)展示文字和文件名。`POST /api/chat/runs/queue/:session` 用请求 ID 追加文字、附件和可选的思考强度。允许只发附件。通过 `agent.send` 写入 `next-turn`，追加时不唤醒已暂停的 Agent。删除和纯文字编辑调用官方 `session/updateQueue`。该命令的编辑操作会替换完整内容，因此编辑带附件的消息时通过 `inbox.replace` 只替换文字块。普通发送接口维持同会话互斥。
- 排队复用[普通上传](#dsh-附件和上传)的清单、原件流和大小限制。DSH 在同一条待发消息内保存文件和图片引用，四格计划按附件记录路径、页数等清单信息和是否有原件。队列列表只返回 ID、正文和文件名。准备下一轮时按引用读取提取文本和图片，原件复用上传时的引用。待发项的引用在 `user/message` 写入时转交会话，移除待发项或删除会话时释放。
- DSH AgentLoop 管理连续轮次，按顺序消费待发消息。业务订阅每轮独立提交，提交失败时阻止后续模型请求。`chat/run` 状态事件的 `next` 带回新任务回执，网页按新请求 ID 继续跟随，保留正在输入的草稿。
- [追问提交](../../web/src/chatRuns.ts)丢失回执后沿用原请求 ID 重试。若服务端返回 409，用请求 ID 查询任务，仅在请求和会话均匹配时确认已受理。队列暂停期间禁用失败轮次的直接重发，仍可恢复已受理的结果。关闭文件编辑时重新检查当前会话的任务进度。
- 停止或失败后保留剩余队列，`POST /api/chat/runs/queue/:session/resume` 从队首继续。手动恢复时先准备模型和工具，再写受理回执。准备失败时仍可编辑、移除或继续发送。若首条消息连接 MCP 期间已有追问入队，先用 `inbox.prepend` 把已受理的首条消息放到队首。DSH 0.4.0-rc.2 没有单独的唤醒接口，这两种情况下同步取出队尾并用 `followup` 放回原位唤醒 Agent。正常连续生成不会重复入队。验证时在一轮生成中连续追问、编辑和删除，刷新后确认队列仍在。覆盖连续三轮共用 Agent、生成时切换模型、D1 提交失败后暂停和继续、上传中上一轮完成、停止后重启并继续发送图文、原件下载、共用附件移除、无人订阅时的逐轮回复和切换会话时的隔离。

当前[本地 workerd 的清理逻辑](https://github.com/cloudflare/workerd/blob/v1.20261001.1/src/workerd/server/server.c%2B%2B#L1506-L1535)可能回收超过 70 秒没有客户端访问的对象，即使生成仍在进行。[本地配置](../../cloudflare/wrangler.jsonc)启用 `LOCAL_CHAT_KEEPALIVE`，同一对象的任务共用一个 [Alarm](https://developers.cloudflare.com/durable-objects/api/alarms/)。首个任务受理时安排，仍有任务时每 45 秒续约，最后一个任务结束时撤销。Alarm 不发起模型或工具调用。生产环境关闭该选项，沿用 `waitUntil`。

[订阅测试](../../web/test/chat-recovery.test.mjs)覆盖回执丢失、断流和离开。[任务测试](../../cloudflare/test/chat-runs.test.mjs)覆盖双窗口同步、断线恢复、连续回复、取消、权限、中断恢复和沙盒文件交付。运行 `pnpm --dir cloudflare run pretest` 后执行 `TEST_CHAT_IDLE=1 pnpm --dir cloudflare exec vitest run test/chat-runs.test.mjs`，让模拟沙盒在无订阅、无轮询的情况下等待 150 秒，检查另一轮结束后原任务仍可完成且只执行一次。浏览器验证首轮刷新、两个会话交替生成、未读状态、多窗口订阅、切换标签页、关闭后回到历史、停止后刷新及续聊。模拟回执丢失后修改设置、停止上传和结果读取失败，核对请求 ID、模型调用次数与开关状态。在另一标签页读完失败任务后，从原页摘要定位到新轨迹，核对原页刚生成的回复仍排在新轨迹之前。编辑 Excel 时检查保存后重开的值、保存失败后的修改和取消后的行为。

普通聊天和侧聊使用 DSH 会话事件。多云对话和看板气泡通过直接发送接口请求 NDJSON。[createChatStream](../../web/src/chatStream.ts) 将增量交给当前回复，[useChatReply](../../web/src/useChatReply.ts) 按画面刷新节奏分批显示。积压的文字越多，每帧显示的内容越多。开启「减少动态效果」或页面在后台时，直接显示已收到的内容。历史消息直接显示全文。

普通聊天和多云对话发送失败时，当前消息列表保留本轮问题、附件和已收到的正文。[回复组件](../../web/src/ChatToolSummary.tsx)把失败原因接在最后一组思考和工具的末尾。收起分组时原因仍可见。若最后是正文，原因显示在正文下方。没有步骤或正文时直接显示原因。提示不展示原始工具参数。当前失败回复下方只显示重试图标。普通聊天的[任务提交](../../web/src/chatRuns.ts)统一校验消息和[原件上传](../../web/src/chatDock/upload.ts)回执中的请求 ID、会话 ID 和任务状态。断网、服务端错误、无效的 2xx 回执或原件上传连续 30 秒没有进度时，最多用同一请求自动重试两次。上传字节数增加时重新计时。明确拒绝和主动停止等待不自动重试。拿到回执前，「停止等待」只中止本地等待，服务端可能已收到请求。受理不明时在当前页手动重试沿用原请求 ID、问题和附件。若已受理，接回原任务，保留当前会话设置。若尚未受理，使用当前设置提交。已受理后读取结果失败，重试只重新读取会话和任务，不再次提交问题。已确认生成失败后重试使用新 ID。原问题下方的铅笔图标可恢复草稿。已有新输入时禁用这两个操作。普通聊天可从顶部「轨迹」查看调用。已受理的失败或停止记录保留在任务快照中，续聊后仍可查看，不写入下轮模型上下文。刷新或切换后，带附件的问题需先编辑并重新添加附件才能发送。多云对话只在当前页面保留失败内容，主动停止恢复草稿。

[轨迹采集器](../../cloudflare/src/chatTrajectory.ts)为每次模型调用的公开思考单独计时。收到首个思考增量时记录 `thinkingStartedAt`，在思考结束、开始输出正文、准备调用工具或请求结束时，按最先发生的事件固定 `thinkingDurationMs`。[replyThinking](../../shared/trajectory.ts) 在思考期间返回 `startedAt`，结束后返回 `durationMs`。[ThinkingStep](../../web/src/AiChatPage.tsx) 仅高亮当前思考的标题，开启「减少动态效果」时保持静态。完成后及重新打开会话时保留分段耗时，缺少计时的历史记录不补算。

普通聊天和多云对话的回复下方单独显示「总耗时」。生成期间从发送开始按浏览器单调时钟每秒更新，跨工具调用不中断，没有公开思考时也显示。成功后[回复统计](../../web/src/ChatUsage.tsx)使用已保存的 [`timing.elapsedMs`](#上下文占比和每轮用量)，与本轮 Token 数一起显示。输入栏上方保留断线重连提示。验证两段思考之间插入工具调用时，检查第一段计时固定、第二段独立计时、折叠和展开不重置计时，正文出现后仅总耗时继续更新。

普通聊天的当前回复通过[轨迹流](../../web/src/trajectory/stream.ts)订阅模型公开返回的思考，每次模型调用独立显示一个「思考过程」，排除失败、中断和非模型记录。每段保留记录 ID 和此前的主工具数 `afterTools`，即使中间没有正文，也能按实际顺序插到对应工具之后。当前段收到思考时展开，开始输出正文或准备调用工具时收起，各段可单独切换，手动选择优先。展开时，思考原文与正文共用逐帧播放和新增文字淡入效果，各自独立推进。折叠期间直接接收全文，重新展开不重播。完成后使用 `assistantMessage.thinking`，[会话详情](../../cloudflare/src/aiChat.ts)按回复 ID 从已保存的轨迹中只提取成功模型步骤的思考。没有思考时省略该字段和折叠区。正文、复制、朗读与后续模型输入均不拼接思考。验证时在生成中切换折叠状态，检查正文出现、重新打开会话和没有轨迹的旧回复。

[轨迹采集器](../../cloudflare/src/chatTrajectory.ts)在工具开始时用[循环](../../cloudflare/src/agent/loop.ts)已完成的正文计算 `replyOffset`，与回复一样去除首尾空白后取 JavaScript 字符串长度。工具开始时从本轮工具目录记录显示名 `toolLabel`（自定义名称生效；MCP 为服务显示名和工具名），读取或运行技能时额外提取技能名。[轨迹流](../../web/src/trajectory/stream.ts)按记录 ID 更新状态，重复帧不增加计数。[实时与完成回复](../../shared/trajectory.ts)经 [toolCallSummary](../../shared/toolCallSummary.ts) 从调用参数生成一行摘要（取首行并截断，可包含原始参数，不含工具结果）。[重新读取会话](../../cloudflare/src/aiChat.ts)按记录重建同样的工具摘要，只返回摘要字段，不返回完整参数或结果。旧工具记录没有位置时归到回复开头，没有工具记录就不显示摘要。

[回复组件](../../web/src/ChatToolSummary.tsx)在正文播放到对应位置时插入分组摘要。含思考的分组默认展开，用树线串起模型步骤与工具，整组可折叠。同一位置的调用按显示名计数，失败和中断包含在次数里并另标状态。展开后按开始顺序展示操作，仅对执行中、失败和中断的调用标明状态。`run_skill` 调用带工具结果时，在该行下方直接显示终端卡片：完整 argv 命令（`bash -lc` 等包装显示脚本原文）、`workspace` 提示符、状态点和复制按钮，以及完整工具结果输出（含截断标注与完整输出文件名），不限制显示高度；其他工具不展开结果。失败回复在本地展示时保留公开思考和调用顺序，但不带出命令输出。显示名取自调用记录里的工具目录名称，与「更多 → 能力 → 工具」中的名称一致；旧记录没有记录名时使用内置默认名，未知工具显示「工具调用 · 英文函数名」。办公技能显示 Word 文档、Excel 表格、PPT 演示文稿或 PDF 文档，内置产品技能显示「四格计划」，其他技能显示实际名称。名称过长时单行省略；工具行在显示名后附参数摘要（如命令首行、文件路径、关键词），摘要不再按固定字符数截断，`run_skill` 的完整命令由展开的终端卡片展示。运行技能命令时，传了技能名的 `run_skill` 显示「运行技能」和技能名，未传时显示目录中的「运行沙盒命令」；MCP 工具显示「服务显示名 · 工具名」。图标统一由[工具展示表](../../web/src/chatToolPresentation.ts)提供。工具摘要不写入正文，不进入后续模型请求、复制或朗读。历史消息由轨迹记录重建 `run_skill` 输出与命令，无需迁移旧消息。详见[流式记录测试](../../web/test/trajectory.test.mjs)、[正文与分组测试](../../web/test/chat-markdown.test.mjs)和[历史读写测试](../../cloudflare/test/chat-trajectory.test.mjs)。

普通聊天和多云对话中，用户文字气泡右下方提供「复制消息」，发送中也可使用。与「复制回复」共用复制反馈，只复制该条消息的文字并保留换行，不包含附件。[复制回复](../../web/src/chatClipboard.ts)将 Markdown 原文写入纯文本格式。支持富文本的浏览器同时写入本条回复各段正文的 HTML，排除工具、思考、代码语言栏和操作按钮。见[复制测试](../../web/test/chat-clipboard.test.mjs)。

普通聊天、多云对话和[侧边聊天](../../web/src/chatDock/SideChat.tsx)的回复正文启用 [ChatMarkdown](../../web/src/ChatMarkdown.tsx) 的 `prose` 模式。按工具位置切段后，用 [Streamdown 2.8.4 的分块函数](../../web/vendor/streamdown/parse-blocks.tsx)和 `marked` 划分 Markdown 块。直接保留上游单文件和[许可及出处](../../web/public/streamdown-LICENSE.txt)，避免打包整套渲染依赖。每块用 `markdown-to-jsx` 渲染，禁用原始 HTML。已稳定的块复用渲染结果，只有末块在生成时用 `remend` 补全。遇到脚注、引用链接定义或页内链接时，同段正文一起编译，以保留跨块引用和同名标题的编号。历史中的原文、工具偏移和附件链接不变。

[正文排版](../../web/src/chat-markdown.css)使用 15px 字号和 24px 行高，正文加粗字重为 600。英文与数字优先使用设备已有的 Anthropic Serif，其次使用随站点提供的 Lora 拉丁字形（[字体许可](../../web/public/lora-LICENSE.txt)）。中文沿用系统衬线字体。宽屏正文有效行宽最多 676px，一级标题从 `h2` 开始。有序列表正文缩进 37.5px，列表项间距 3.75px，列表后的段落留白 22.5px。普通聊天和多云对话的工具摘要字号为 15px，「滚动到最新消息」使用直径 36px 的圆形按钮。宽表格和代码块占满消息列，可独立横滚。代码块稳定后再按需加载[对应语言的 CodeMirror 语法](../../web/src/chatHighlight.ts)，[高亮组件](../../web/src/ChatCodeTokens.tsx)保留原文和滚动容器。回归时检查[长文追加和页内链接](../../web/test/chat-markdown.test.mjs)、[代码着色](../../web/test/chat-highlight.test.mjs)及[首屏分包](../../web/test/static-loading.test.mjs)，并在手机和分栏中检查长行不撑宽页面。

[ChatMarkdown](../../web/src/ChatMarkdown.tsx) 仅在预览时补齐未闭合的 Markdown，只让新增文字淡入。聊天页保留同一条回复，由 `MessageScroller` 跟随内容增长，向上翻阅时暂停跟随。[AssistantReply](../../web/src/AiChatPage.tsx) 分别测量思考和正文的高度，换行时平滑展开。思考内容在[聊天布局](../../web/src/ai-chat.css)中最多占 200px，短内容按实际高度显示。达到上限前，贴底的消息列表随思考区同步滚动。达到上限后，新增思考只在区内滚动。上翻暂停跟随，滚回底部或在生成中重新展开时恢复跟随。历史和失败回复展开时从头阅读。验证多步回复时，在首段正文出现后手动展开思考，保持在底部。后续思考成批到达时应分帧显示，换行时下方正文应保持稳定，继续输出正文时不应跳回顶部。折叠后再展开，检查已有文字不重复淡入。开启「减少动态效果」后检查文字直接显示。在桌面和手机上追加超过 200px 的思考，检查外层高度不再增长。向上翻阅后追加思考，检查阅读位置不变，滚回底部后继续跟随。重新打开历史消息，检查可以独立滚动到最后一行。收到 `done` 后以服务端保存的原文为准，复制和朗读也使用原文。停止成功、报错或断流会撤下预览并保留输入。

## 失败排查

- 主请求失败由 [API 边界](../../cloudflare/src/http.ts)记录。先查 `api.request_failed` 的 `upstreamStatus`、`reason` 和 `upstreamRequestId`，再读 `upstreamBody` 中供应商的原始错误。非 2xx 响应、HTTP 200 返回的 JSON 错误和流中的错误帧各自保留原文。应用按[日志规范](../code-standards.md#应用日志)遮盖凭证、隐私字段与回显的对话文本，正常回复和错误帧之前的流式正文不进入日志。[模型流](../../cloudflare/src/chatStreams.ts)只保留最后一次尝试的诊断信息，工具降级、拆分摘要或压缩重试成功后不会把中间尝试当成主请求失败。
- 标题或摘要生成失败时仍可保留主回复。按会话编号查找 `chat.title_failed` 或 `chat.summary_failed`。排队消息准备失败时查找 `chat.queue_prepare_failed` 及该消息的请求编号。见[标题测试](../../cloudflare/test/chat-title.test.mjs)和[上下文测试](../../cloudflare/test/ai-chat.test.mjs)。
- [工具执行](../../cloudflare/src/agent/tools.ts)中的 SQLite 和程序异常记为 `chat.tool_failed`。通过 `message`、`stack` 和 `cause` 查看脱敏后的异常消息、调用栈及底层原因。模型和轨迹仅收到「工具调用失败」。参数校验错误仍向模型提供可修正的信息，并保留 `ToolArgsError` / `INVALID_ARGS`。见[工具测试](../../cloudflare/test/agent.test.mjs)和[参数诊断测试](../../cloudflare/test/tool-args.test.mjs)。
- MCP 服务无法发现、连接或调用时，分别查找 `mcp.discovery_failed`、`mcp.connection_failed` 和 `mcp.call_failed`。MCP 发现失败保留上游响应、请求编号与 SDK 异常。技能目录保留 HTTP 失败、无效 JSON 和缺少列表时的上游原文。沙盒服务、执行或交付文件异常记录 `skill.sandbox_failed`。命令执行失败保留回执的 `error`，命令、文件与标准输出不写入应用日志。见 [MCP 测试](../../cloudflare/test/mcp-config.test.mjs)、[技能市场测试](../../cloudflare/test/skill-market.test.mjs)和[技能执行测试](../../cloudflare/test/skill-execution.test.mjs)。

## 验证

[问题导航测试](../../web/test/chat-questions.test.mjs)覆盖问题与回复的对应关系、预览截断和当前问题选择。[流式测试](../../web/test/chat-stream.test.mjs)检查关闭预览后正文继续更新。在普通聊天和多云对话中检查 1 条和 2 条提问、799px 和 800px 宽度、深浅主题、键盘聚焦与回车跳转。在 2048px 宽屏打开长对话，检查滚动条贴着面板右边缘，消息列和输入栏保持原宽。长对话中跨屏跳转，确认目标问题在顶部、横线高亮并跟随滚动。生成中打开预览，检查完成后正文与预览一致，切换轨迹时导航消失。

[定位动画](../../web/src/chatLocate.ts)先记录首条可见消息的位置，再展开屏外消息测量高度，用位置差修正滚动起点。[定位测试](../../web/test/chat-locate.test.mjs)覆盖缓动时长、实测高度与估算不一致时的首帧、落点高亮和用户中途操作。在长对话中从摘要、来源或侧聊点击定位到屏外消息，检查滚动连续、目标停在留白内并高亮淡出；滚动中滚轮、触摸或按键可打断，减少动态效果时立即定位。

[输入规则测试](../../web/test/chat-attachments.test.mjs)覆盖粘贴阈值和文件限制。[附件接口测试](../../cloudflare/test/chat-attachments.test.mjs)核对首轮请求、工具结果、续聊、跨会话隔离、取消、删除和不支持工具时的反馈。桌面和手机分别粘贴截图与长文、拖入图片并选择多种文档，检查放大与翻页、表格行列、编辑、移除、放回正文、失败重试、停止生成及已发送附件。验证 OpenAI 和 Anthropic 的图像块，核对关闭工具时仍可直发图片，追问时仅按需传图。

- [表情设置与重播](../../web/test/mascot-expressions.test.mjs)和[动作调度](../../web/test/boopface-scheduler.test.mjs)覆盖 33 项默认触发、偏好校验、停用、场景重分配、超时、取消、减少动态效果和冷却。在桌面和手机展开「配置表情」，确认 33 个表情选项共用一个玩偶和一个开关，桌面左右两区等宽等高、手机上下排列。点击表情、停止、重播、切换组、收起再展开，核对玩偶实例复用且选中项与控件一致。检查首次和再次展开都有下拉过渡，开启「减少动态效果」时立即开合。检查本组预览依次切换，拖动滑块后不再继续。关闭开心庆祝并调时，给爱心增加收到回复场景，刷新核对后单项重置。收起面板确认预览停止，开启「减少动态效果」后展开确认未自动播放。检查听写开始和结束、输入上限、看板等待被收到回复打断、空闲入睡及按键唤醒。

在「更多 → 能力 → 工具」核对「全部」「界面感知」及其三个子分类和「会话附件」的行数与分类计数，在桌面和手机上打开表头分类菜单，检查菜单与按钮等宽、左右对齐。「全部界面」和「计划总览」的计数达到两位数时，名称仍应完整显示在一行。用超长名称检查菜单和按钮末尾的省略号，确认计数和勾选标记仍可见。用方向键移动焦点，回车或空格切换分组的展开状态。选中「计划总览」后再打开菜单，分别收起两组，确认「全部」仍可选、表格内容不变，重新展开后「计划总览」仍有勾选标记。检查 Esc 关闭菜单并保留选择。搜索另一分类的工具再清空，检查计数和原选择恢复。逐行打开配置，核对字段顺序和各自的调用条件。

在工具列表和感知范围中核对[工具定义](../../web/test/chat-tool-definition.test.mjs)，检查无参、可选字段、嵌套对象、图文结果和待确认提示。打开内置工具的「原理」页并逐步展开源码，核对[工具名、示例参数和对应代码](../../web/test/chat-catalog.test.mjs)。在桌面、手机横屏和竖屏确认标题和按钮不移位，长代码在正文内换行滚动，返回与关闭行为和系统扩展一致。核对切换和展开期间未发出工具调用或配置请求。在列表和配置中分别修改「查看近期计划」，核对双方和重新打开后的状态、`read_plan_board` 与 task 工具的依赖提示及失败后重试。检查关闭的「创建计划」仍能查看原理。分别点工具行尾的铅笔按钮和弹窗标题栏「原理」左侧的「编辑」，修改显示名称、说明和 `parameters` 后保存，确认列表、详情和感知范围显示新名称，列表的「说明」列显示新说明，弹窗显示「自定义工具定义」、再次打开保留新值、下一条消息的工具声明使用新说明和新参数但不包含显示名称，且工具仍按原逻辑执行。核对空白或超长名称、空白或超长说明、非法 JSON、`parameters.type` 非 `object`、缺少参数和超限内容时的提示及未保存状态；确认英文函数名不可修改。进入原理页时隐藏「编辑」按钮，返回后恢复。点「取消」或关闭弹窗后重新打开应回到已保存值；点「恢复默认」并保存后恢复默认名称、说明、参数和「标准工具定义」，对应自定义标记消失。保存失败时草稿应保留并显示错误。在 Agent 循环的只读目录中确认显示自定义定义且没有编辑按钮。切换工具开关、刷新页面和从感知范围进入详情时，确认自定义定义保留且与开关互不覆盖。

在「更多 → 插件 → 扩展」检查 AI 戒烟劝告开关，逐一打开聊天扩展详情。确认压缩、重复调用保护和工具调用摘要均显示「始终启用」，无开关、模型选择器和编辑框。分别选择目录窗口、已保存窗口和未知窗口，核对输入栏与详情、原理中的窗口一致。验证 1,000,000 Token 窗口的自动阈值为 983,616。分别测试提前压缩、高于自动阈值、只设阈值的模型。窗口和阈值均未知时提示应急压缩。核对同批相同查询只执行一次且仍可继续翻页的示例。检查长对话的压缩轨迹，核对每批输入、保留条数和摘要。在桌面、手机横竖屏下分别展开和收起各步「源码」，检查文件、行号、长行换行和结果示例。核对同一视口下设置和原理的边界相同，输入长行和滚动源码时标题与关闭按钮不移动。核对「原理」和「返回」在关闭按钮左边的同一位置，标题左边缘保持对齐，滚到源码末尾时「返回」仍可见。检查两页的标题均为当前扩展的名称，「原理」和「返回」都只显示文字。点「返回」或按 Esc 后应保留滚动位置，焦点回到「原理」。在详情页和展开源码的原理页分别点「×」和弹窗外的遮罩，一次就应回到扩展列表。检查扩展单项及整体折叠，核对参数，确认更改配置不影响历史快照。会话标题改在「更多 → 运行时插件」中验证：关闭 `SessionTitleService` 后聊天仍可完成且不再出现新的标题请求；重新开启后在「模型分配」选择独立标题模型并新建普通聊天，核对侧栏、顶栏和刷新后的标题；手动改名后继续提问，确认标题保留。[标题测试](../../cloudflare/test/chat-title.test.mjs)覆盖全消息生成、独立标题模型、失败保留旧标题、停用和手动改名钉住。

在桌面和手机打开「用户扩展」，未配置模型时尝试开启主动关心，确认只在操作时弹出提示，开关回弹。配置模型后，搜索并打开长期记忆和主动关心，保存偏好、话题和关心频率，刷新核对。清空后先撤销，再确认遗忘，核对多云日记仍可单独管理。搜索「日记」，确认「多云日记」和「我的日记」只在「系统扩展」中出现。切换「多云日记」并刷新核对。先授权「我的日记」再单独开启搭话查阅，撤销授权后检查对应开关也已关闭。验证模型选择静默时总览不弹出搭话。

在桌面和手机上展开、收起「最近」，确认当前对话和草稿保留。在「日记」和多条会话间连续切换，检查高亮跨过滚动区边界时没有截断，滚动后仍对齐选中行。在深浅主题下快速划过多条会话再移出侧栏，检查悬停高亮跟随移动、移出后消失，选中项保持不变。在标题、图钉和「⋯」间移动，确认[历史对话行](../../web/src/ai-chat.css)底色统一且不重复滑动。用 Tab、方向键、回车和 Esc 操作菜单，检查焦点。置顶较早的对话，刷新后取消置顶，检查排序。再试重命名、取消删除、确认删除和加载更早的对话。

在宽屏和手机上对比看板、新聊天、历史会话和多云对话。使用 Base Vega 配色时，单行输入栏应高 52px、圆角 26px。展开「＋」菜单，确认保留附件和听写选项，且没有快捷提问。输入长文并添加附件，检查放大和收起时文字、附件和底部按钮的位置。分别用回车和发送按钮发出首条消息，检查输入框下移时按钮不变形，多行草稿清空后输入框平滑收回单行高度。普通聊天发送途中停止生成，确认保留已收内容并可编辑问题。开启「减少动态效果」后重试，输入框应直接就位。

在桌面和手机上切换计划、日记、健康、攒钱、人生地图、博客、助手配置、多云日记、「更多」和对话。确认每页只显示一个输入栏。在「更多」中检查技能卡片、工具开关、定时任务列表和详情，确认列表能延伸到主栏底边。收起、展开、输入多行草稿和添加附件后，滚到底部仍能操作最后一项。手机横屏时还要检查侧栏遮罩和加载失败后的重试按钮。收起后进入对话再返回，刷新或重开浏览器，确认仍为气泡。在两个独立浏览器中登录同一账号，电脑收起后首次打开手机页面，检查显示气泡。用手机展开，切回电脑确认同步。再检查同一浏览器其他标签页、离线读取和首次使用本地偏好。见[工作区输入框测试](../../web/test/workspace-chat.test.mjs)和[跨会话读写测试](../../cloudflare/test/workspace-chat.test.mjs)。

在个人设置、博客和聊天的「更多」页，分别用 901px 宽、宽屏和手机窗口检查输入框和提示的水平中点与窗口中点一致。切换个人设置与博客、显示或隐藏大纲、更改常驻滚动条设置，确认输入框全程不横移。在看板和博客输入多行草稿、添加附件，连续收起再展开。检查双箭头和气泡的宽高相等，移动时不反向、不遮挡发送按钮。在 2048px 和更宽的窗口下，确认气泡与主栏右边缘的距离保持不变。用键盘展开，确认焦点回到输入框，文字和附件仍在。开启「减少动态效果」后应立即切换。

在桌面和手机上点击上下文圆环或百分比、回复下方的数字，检查弹窗及 Esc 关闭。验证没有历史统计的回复只显示模型窗口。切换普通聊天、多云对话和模型，核对[占比](../../web/test/chat-context.test.mjs)与当前窗口。刷新后确认每轮用量、首字耗时和均速仍在。检查[模型列表](../../cloudflare/test/quit-advice.test.mjs)返回真实窗口、只有输入上限、只含 ID 和查询失败的情况。用工具和压缩摘要分别验证本轮合计与最后一次请求用量，检查取消后历史无变化。

在看板和聊天页展开强度面板。点击滑条、来回拖动、按方向键和恢复默认时，检查填充条末端始终跟随滑块中心。按 End 后检查紫色光点动画，按左方向键后应恢复蓝色。重新打开面板时滑块应停在当前档位。开启「减少动态效果」后确认切换档位立即生效，最高档保持紫色且光点静止。手动调节和恢复默认强度后分别发送消息，核对请求中的 `reasoningEffort`。

点面板里的模型名，确认列表与面板不会同时出现，当前模型带勾。按 Esc 退回强度面板。切换到无可调档位的模型，再选「默认」，检查模型和滑块。

在桌面和手机上打开「更多 → 能力 → 运行时插件」，核对标题显示 Cordis 版本和已启用数量，顶部搜索框左侧紧邻「全部」「可开关」「核心固定」筛选，内容区不再重复显示筛选；表格每行显示插件名、说明和启用开关，可开关分组在上、核心固定分组在下；固定插件的开关保持开启且不可关闭；点插件行打开详情，核对用途、Cordis 运行时名、npm 包名、版本、控制方式和当前状态，并可直接开关；可选插件关闭后仍留在列表且已启用数量减一，刷新后仍保持关闭，再打开后恢复；切换筛选，核对选中浅底横向滑动、分组、按钮计数和筛选后只显示对应插件，开启「减少动态效果」后选中态立即切换，搜索插件名、包名、版本和说明时计数同步变化，清空后恢复原筛选，无匹配时显示空结果，读取失败时显示错误和重试。核对感知范围的「更多」组列出运行时插件，并从该页提问确认只传递页面名称。对照[循环演示测试](../../web/test/agent-loop.test.mjs)，检查三个示例、节点跳转、播放和暂停、最后一步重播、源码展开与参考链接。按[接入位置测试](../../web/test/agent-loop-catalog.test.mjs)核对标签、阶段切换、停用状态、空目录和失败重试，确保只读目录不会调用 MCP 发现或展示连接密钥。分别从示例和真实回放打开循环外扩展，核对线路切换、关联跳转、两项日记授权与读取顺序、提醒失败分支和源码。核对深浅色和窄屏下的连线、控制按钮及长参数换行。确认「感知范围」的「更多」组列出 Agent 循环，从新页提问只改变[页面名称](../../cloudflare/test/chat-tools.test.mjs)。

按[回放选择测试](../../web/test/agent-replay-picker.test.mjs)和[回放步骤测试](../../web/test/agent-replay.test.mjs)检查普通聊天搜索、翻页、更换会话、失败重试、按回复 ID 关联和无轨迹的旧轮次。核对并行 Skill 与 MCP、工具拒绝后的重试、扩展失败和中断。对照[轨迹测试](../../cloudflare/test/chat-trajectory.test.mjs)与[技能分页测试](../../cloudflare/test/skill-execution.test.mjs)检查各次模型请求的统计和重复检查状态，确认回放只发起读取请求。

在桌面和手机上首次从侧栏打开「更多」，确认默认选中「插件 → MCP」，面包屑显示「四格计划 > 更多 > MCP」。用鼠标或键盘打开下拉菜单，确认依次显示「插件」和「能力」，两项均无图标，选中后菜单收起，右侧只显示该组的标签。切到「能力」应选中工具，面包屑最后一项变为「工具」，右侧依次是感知范围、Agent 循环和运行时插件。切换到感知范围，确认标题下方没有说明文字，面包屑最后一项同步变为「感知范围」，页面按「计划」「AI 与助手」「健康」「记录与生活」「更多」「设置」六组展示，默认全部展开，点分组标题可独立收起和展开，核对收起和展开的高度过渡以及二级页面的缩进和左侧引导线。切换筛选时确认空分组隐藏、分组计数跟随筛选，输入搜索词后命中的分组重新展开。检查「配置」按钮对齐，沿用全局的页面没有展开箭头。用键盘依次展开顶部「全局」和单独配置的页面，检查前一行收起，共用卡片只在顶部出现，页面只显示本页添加项，已选总数包含共用项且不重复计数。确认展开后的卡片不被分组裁切，核对技能、工具、扩展、MCP 服务和上下文各自的标签、说明和控件，卡片开关可直接启停对应能力并同步来源页，点卡片打开与来源页一致的详情，运行时上下文没有开关和详情。点「计划总览」行的「配置」，确认面包屑显示「四格计划 > 更多 > 感知范围 > 计划总览」，编辑页没有单独的返回箭头、页面标题、共用项统计和说明文字，顶部筛选行左侧是「全部」「已选」「未选」，右侧依次是类别下拉、「仅用全局」和「保存配置」，保存按钮与类别下拉对齐，窄屏换行后仍可操作；点面包屑中的「感知范围」回到列表，确认焦点回到该行的「配置」按钮；再点「配置」，切换「已选」「未选」、搜索词和类别，核对勾选及总数。分别给计划总览和 AI 聊天选择不同能力，确认保存并刷新后各自显示，未配置页面沿用全局。验证取消不保存，「仅用全局」只清除本页选择。按页面名、关联项和不存在的词筛选。再输入搜索词，切到插件，依次检查 MCP、技能、扩展、定时任务、角色和性格。返回能力后确认恢复感知范围和搜索词。检查顶部下划线贴合所选标签，旧面板不占空间。开启「减少动态效果」后再试，确认分组切换立即完成。检查工具页直接显示带分类菜单的表格，除感知范围设置页外其他页面各有一个可见主标题，核对表格和卡片的技术标签，检查窄屏下工具行、长技能名和开关不溢出。用中文描述、英文标识和不存在的关键词检查[搜索结果](../../web/test/chat-catalog.test.mjs)，清空后应恢复原筛选结果。

从空列表和筛选结果分别点「连接 MCP」。粘贴单个服务的 JSON，检查默认名称，尝试重复标识和多个服务。保存后核对[工具发现](../../cloudflare/test/mcp-config.test.mjs)的总数，勾选并保存，再点卡片核对相同的字段顺序、值和勾选。搜索和滚动长清单，检查可写工具不可选。分别取消和保存修改，刷新后核对卡片、授权、开关和被筛掉的服务。用工具说明筛出一个服务，勾选后点「抓取工具」，确认只请求该服务且搜索和勾选保留。模拟抓取失败后重试，检查保存失败时保留草稿，更换地址后重新抓取并清除旧授权。用「批量编辑」删除测试服务，确认其他服务保留。

在桌面、手机竖屏和横屏打开三个 MCP 配置入口。分别带着未写完的 JSON、工具搜索和待保存的选择点「原理」。检查标题、弹窗尺寸和右上角按钮位置不变，配置表单和保存按钮隐藏。逐个展开[四步源码](../../web/test/chat-catalog.test.mjs)，核对文件、行号和内容，确认没有请求 MCP 或显示草稿中的认证信息。分别用「返回」和 Esc 回到配置，核对草稿与滚动位置。再从原理页点「×」或遮罩，确认直接关闭，重新打开只显示已保存的配置。

在多云日记中留一篇便签，给今天的计划加星，在上次搭话间隔结束后重新登录。让模型延迟两秒返回，确认问候先于普通计划开场展示，刷新不重复问候。关闭模型或让模型返回错误，确认总览不显示固定问候。

在「更多 → 插件 → 性格」检查[预设、搜索和单项恢复](../../web/test/personalities.test.mjs)。编辑未选中的性格，刷新后核对修改和原选中项。点「使用」后与助手配置和多云对话交叉检查。分别取消和保存单项恢复，再取消和确认全部重置。用[助手设置测试](../../cloudflare/test/assistant.test.mjs)核对角色、模型和下一轮回复口吻。模拟保存失败后重试，检查手机键盘和底部操作栏不遮挡报错。

在桌面和手机上检查助手配置的双列选择和单行朗读。为「随和」关闭主动搭话，刷新并进入总览，检查没有问候、操作搭话或定时闲聊，仍能收到到点提醒。为「沉默寡言」开启主动搭话，检查首次问候和定时搭话。用[搭话规则测试](../../cloudflare/test/assistant.test.mjs)核对四种场景、长度、重复拦截、关闭避重、预览隔离、改名与重置。配置音色后试听、开启朗读，刷新后核对，编辑再取消应保留原音色。见[开场与提醒测试](../../web/test/plan-conversation.test.mjs)和[搭话接口测试](../../cloudflare/test/ai-chat.test.mjs)。

在多云对话中输入草稿，从小窗切换角色、性格、模型和思考强度，检查草稿和输入栏。反向从输入栏修改模型和强度，核对小窗和下一轮发送的选择。验证保存角色或性格失败时的提示和回滚，刷新后核对已保存的值。用深浅主题检查两列性格选项、悬停和选中状态。缩窄窗口后点右上角按钮展开小窗，滚动至最后一项并选择，检查改名后的长名称、图标和勾选位置。确认选完一项可以继续操作，用 Esc 依次关闭菜单和小窗。

在桌面和手机上新建普通聊天，确认没有选中角色。输入 `@` 选中角色，发送两轮，再开新聊天检查没有继承。切回原会话，换角色并刷新，再取消角色。核对每轮发给模型的系统指令、用户正文和多云独立配置。

分别从普通聊天和多云进入「更多 → 插件 → 角色」，检查标记跟随各自的选择。筛掉选中角色时，其他卡片不应出现标记。清空搜索后检查原标记恢复。点头像、角色名、标记、说明和留白，或用 Tab 聚焦卡片后按回车或空格，确认打开对应角色的编辑弹窗。单独操作开关应只切换启停状态。修改角色名称、停用和重新启用后再核对标记。

在桌面与手机上用没有用户技能的账号打开技能页，检查内置技能可见。在技能页和感知范围打开内置技能，确认默认选中 `SKILL.md`，可浏览文件和复制文本，没有编辑与启停入口。点「四格计划」切换到「使用手册」，选择主题后返回技能文件。开启同名用户技能，分别检查用户包和内置原包。从页头创建或导入第一个技能，检查用户技能可以编辑、下载和启停。按分组、标识和说明搜索，核对[技能列表测试](../../web/test/skill-catalog.test.mjs)，两组均无匹配时只显示一次「没有匹配的结果」。用[技能包测试](../../cloudflare/test/skill-package.test.mjs)中的目录结构验证文件夹、ZIP 和单文件预览，切换脚本、参考资料和二进制资源，导入后从编辑器下载并比对内容。用[编辑器测试](../../web/test/skill-editor.test.mjs)核对目录分组、路径冲突、目录移动、文件大小与二进制往返。折叠目录后向其中添加文件，检查自动展开、选中和路径导航。检查深浅色下的行号、长行折行、语法高亮以及同路径替换后的内容。新建和编辑都要切换文件、保存后重新打开，检查重名和校验失败时保留草稿，取消修改或放弃草稿时不写库。改名后核对 `agents/openai.yaml`、下载的 ZIP 和 `skill` 读到的引用，检查相似名称及二进制内容保持不变。

用[网关测试](../../cloudflare/test/skill-gateway.test.mjs)检查固定目标、鉴权和禁止跟随重定向。用[技能执行测试](../../cloudflare/test/skill-execution.test.mjs)验证四个原包、8K 连续翻页、16K 章节跳转、视觉检查、手改续读与会话隔离、独立生成、技能激活、检查失败重试、只检查不交付、多命令顺序、日志长度、命令格式和文件名校验、输出超限的标注、完整输出回读与下载打包、非法输出文件响应、下载鉴权和级联删除。按[开发说明](../CLOUDFLARE.md#聊天技能沙盒)检查本地的远程绑定，在普通聊天中直接要求生成 Word、PPT、带公式的 Excel 和由 Word 导出的 PDF。用[文件面板测试](../../web/test/chat-files.test.mjs)检查分组、格式和外部链接，用[回复文件测试](../../web/test/chat-reply-files.test.mjs)检查交付文件和完整输出的卡片、下载与全部下载。桌面及窄屏检查仅选中文件加载对应资源、PPT 和 PDF 只读、Word 改文字和 Excel 改公式后可取消或保存、保存失败可重试。刷新会话，逐个下载并与 ZIP 中的文件比对，打开原件检查中文排版和公式重算。再用带模板和检查脚本的写作技能验证附件读取、脚本输出与 PNG 渲染。无沙盒绑定时技能工具只提供 `skill`。线上连接和主机检查见[京东云沙盒](../../sandbox/README.md)。

打开「技能 → 技能市场」，检查来源切换、榜单、分类、加载更多、中文搜索、单个来源限流重试、GitHub 仓库及文件链接。预览返回后核对搜索词，导入后停用并再次导入同名技能，刷新后应保持停用。用[市场列表测试](../../web/test/skill-market.test.mjs)、[前端请求测试](../../web/test/ai-chat.test.mjs)、[ClawHub 测试](../../cloudflare/test/clawhub.test.mjs)和[其他来源测试](../../cloudflare/test/skill-market.test.mjs)验证来源区分、分页、登录、只读预览、限流和无效内容。

独立验证可在项目根目录运行 `pnpm --dir cloudflare exec vitest run test/agent.test.mjs`，覆盖[无扩展聊天、按需调用、预算和清理](../../cloudflare/test/agent.test.mjs)。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[前端流式解析与取消](../../web/test/ai-chat.test.mjs)、[增量显示与追赶](../../web/test/chat-stream.test.mjs)、[流式 Markdown](../../web/test/chat-markdown.test.mjs)、[会话写入与压缩](../../cloudflare/test/ai-chat.test.mjs)、[每日会话](../../cloudflare/test/mascot-conversation.test.mjs)、[上下文](../../cloudflare/test/assistant.test.mjs)、[工具模式和来源隔离](../../cloudflare/test/chat-tools.test.mjs)、[技能加载](../../cloudflare/test/ai-chat-skills.test.mjs)、[服务卡片与连接编辑](../../web/test/chat-catalog.test.mjs)、[MCP 配置与发现](../../cloudflare/test/mcp-config.test.mjs)和 [MCP 工具](../../cloudflare/test/mcp-chat.test.mjs)。
