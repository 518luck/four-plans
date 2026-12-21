# Anthropic document-skills

[上游插件清单](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/.claude-plugin/marketplace.json)中的四个目录以独立 ZIP 存入 vendor.json。每个包保留原始 SKILL.md、LICENSE.txt、脚本和全部资源，采用 Apache-2.0。office- 前缀只用于应用内路由。Worker 按名称解压，不从网络下载或执行上游代码。

升级时先审查上游差异、许可证和镜像依赖，更新 sync.py 的 REV 和这里的链接，执行 `python3 cloudflare/office/sync.py`，再运行技能与沙盒回归测试。不要手动编辑生成文件。
