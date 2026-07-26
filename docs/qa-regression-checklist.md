# Instant LLM 回归与发布检查

本清单把 UI/UX 迭代中的可验证项固定下来。自动化项目运行 npm test；其余项目在 uTools 宿主中按本文件记录结果。

## 已固化的自动化样例

| 场景 | 覆盖位置 | 断言 |
|---|---|---|
| 正常连接 | tests/preload-services.test.cjs | Chat Completions 请求、模型名和最小测试输出正确 |
| 自定义 Header | 同上 | 自定义 Header 会发送，Content-Length 不可被覆盖 |
| 本地模型 | 同上 | 空 Key 不发送 Authorization |
| 错误分类 | 同上 | 401、429、503 的用户提示可区分 |
| 流式输出 | 同上 | reasoning 和 answer 分别送入结果窗口 |
| 首包超时 | 同上 | 缩短版超时会取消请求并结束 |
| 结果窗恢复 | 同上 | 停止、重试与打开对应 API 会作用于匹配请求 |
| 结果窗尺寸 | 同上 | 保存后的尺寸会复用，并在当前工作区内 Clamp |
| Secret 存储 | 同上 | 优先 Electron safeStorage；uTools 宿主回退 dbCryptoStorage；两者都不可用时拒绝写入，不降级为明文 |
| 旧数据迁移 | tests/secure-api-state.test.cjs | Key/Header 迁入安全存储；失败时不覆盖旧公开配置 |

## Provider 能力表

| Provider | Key | 高级参数 |
|---|---|---|
| OpenAI、DeepSeek、硅基流动、OpenRouter、Groq、Together、Kimi、Ark、通义、智谱 | 必填 | 按服务商预设显示 |
| Ollama、LM Studio | 可选 | 按本地 OpenAI-compatible 能力显示 |
| 自定义兼容服务 | 默认必填 | `temperature`、`top_p`、`top_k`、`max_tokens`、`reasoning_effort` |

每个 API 还可使用加密保存的可选 JSON Header；导出仅包含模板，不包含 Key、Header 或历史。

## 安全存储结论

- API Key 和自定义 Header 均只进入 preload 管理的加密存储：优先 Electron safeStorage 加密文件；uTools 未提供该能力时使用其 dbCryptoStorage。
- localStorage 仅保存 API 的非敏感元数据、模板、历史和偏好。
- 旧版明文 Key/Header 在任一加密后端可用时迁移；迁移失败时保留旧配置，不覆盖或删除。
- 两种加密后端均不可用时，带 Key 或 Header 的新配置会被阻止保存；无 Key 的本地模型仍可保存。

## uTools 手工回归

- [ ] 打开空配置：完成“连接模型 → 创建模板 → 粘贴文本试跑”。
- [ ] 浅色与深色：520 × 420、720 × 500、1280 × 720 无横向滚动；表单标题和底部操作始终可见。
- [ ] 键盘：打开编辑器后焦点进入表单；Esc 提示放弃未保存内容；Cmd/Ctrl+S 保存；模板 Cmd/Ctrl+Enter 保存并试跑。
- [ ] API：测试成功、错误 Key、模型不存在、限流与本地无 Key 模型均有可理解反馈。
- [ ] 结果窗口：在四个工作区边缘触发，窗口不越界；停止、关闭、重试、打开对应 API、复制回答、复制完整内容均可用。
- [ ] 输出：长 Markdown、代码块、链接、中文、Emoji、reasoning 和长回答；上滚后自动追随暂停且“回到最新”可用。
- [ ] Feature：新建、编辑、删除、重新同步和重启后，动态 over Feature 与模板一致。
- [ ] 隐私：关闭历史、单条删除、清空、7/30 天与 100 条保留策略；导出 JSON 不含 API Key、Header 和历史。
- [ ] 多显示器/高 DPI：在每块屏幕边缘触发结果窗，确认工作区 Clamp 生效。

记录 uTools 版本、系统版本、显示器布局和实际 Provider 后，再将对应复选框作为发布证据归档。
