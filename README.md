# API Config Manager

> 声明：本项目基于 API Config Manager（ https://github.com/Lorenzzz-Elio/api-config-manager ）进行二次修改与适配，仅限个人自用，原项目版权归原作者所有。

一款用于 SillyTavern / TauriTavern 的原生第三方扩展插件，用于保存、分组管理并一键切换多个 API 配置。

## 核心功能
- **多来源配置管理**：支持 Custom（OpenAI 兼容接口）、Google AI Studio（直连 Key 或反代）与 Google Vertex AI（Express 模式 / Full 服务账号模式、区域与可选反代）。
- **一键拉取当前配置**：展开“添加新配置”后可一键读取上方酒馆当前已调好的 API 来源、端点、模型及激活密钥。
- **全局副 API 小钥匙快速填写**：在酒馆任意扩展或弹窗中点击 URL / 密钥 / 模型输入框时，右侧自动浮现小钥匙按钮，点选方案即可整套联动（或单框）快速填入，标题栏支持一键开关。
- **分组与折叠记忆**：支持为配置设置自定义分组，分组折叠状态自动保存。
- **一键切换与选模**：点击应用即可切换 API 来源、写入/复用密钥、自动触发重连并选中预设的首选模型。
- **在线获取模型列表**：填写连接信息后可直接拉取可用模型列表供快速选择。
- **本地数据存储**：所有配置保存在本地酒馆的 `extension_settings` 与密钥系统中，适配桌面端与移动端界面。

## TauriTavern 安装与使用

### 安装方式
1. **通过 Git URL 安装**：在 TauriTavern 的扩展管理页面选择安装扩展，填入本仓库地址：
   ```text
   https://github.com/licedy/api-config-manager.git
   ```
2. **手动安装**：将本仓库文件放入酒馆第三方扩展目录 `public/scripts/extensions/third-party/api-config-manager/`，重新加载页面并在扩展设置中启用即可。

### 基本使用
1. 打开 API 连接界面（自定义 API 区域下方）或扩展设置中的 **API配置管理器** 面板。
2. 填写配置名称、分组（可选）、API 来源、接口地址/反代信息与密钥，可手动填写或点击 **获取模型** 选择首选模型，然后点击 **保存配置**。
3. 在下方分组列表中点击对应卡片的 **应用** 即可快速切换并连接；支持随时 **编辑** 或 **删除**。

## 开源协议
本项目沿用原仓库的 [MIT License](LICENSE)。
