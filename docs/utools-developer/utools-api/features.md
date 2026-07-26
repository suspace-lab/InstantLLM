# 动态指令

> 来源：https://www.u-tools.cn/docs/developer/utools-api/features.html
> 抓取日期：2026-07-26

动态指令很多时候，插件应用中会提供一些功能供用户进行个性化设置（例如：网页快开插件应用），这部分配置无法在 plugin.json 事先定义好，所以我们提供了以下方法对插件应用功能进行动态增减。

utools.getFeatures([codes])获取所有动态指令

类型定义ts
function getFeatures(codes?: string[]): Feature[];
codes 要获取的功能编码集合
Feature 类型定义
示例代码js
// 获取所有动态功能
const features = utools.getFeatures();
console.log(features);
// 获取特定 code
const features = utools.getFeatures(["code-1", "code-2"]);
console.log(features);
utools.setFeature(feature)设置动态指令

类型定义ts
function setFeature(feature: Feature): void;
feature 类型参考 Feature 类型定义
示例代码js
utools.setFeature({
  code: Date.now().toString(),
  explain: "测试动态功能",
  // "icon": "res/xxx.png",
  // "icon": "data:image/png;base64,xxx...",
  // "platform": ["win32", "darwin", "linux"]
  cmds: ["测试"],
});
utools.removeFeature(code)删除动态指令

类型定义ts
function removeFeature(code: string): Boolean;
code 要删除的功能编码
示例代码js
utools.removeFeature("code");
utools.redirectHotKeySetting(cmdLabel[, autocopy])跳转(前往) uTools 设置界面，引导用户配置指令全局快捷键

类型定义ts
function redirectHotKeySetting(cmdLabel: string, autocopy?: boolean): void;
cmdLabel 指令名称
autocopy 是否自动复制（默认为 false），如果设置为 true cmdLabel 应设置为「匹配指令」名称
示例代码js
utools.redirectHotKeySetting("剪贴板");
utools.redirectHotKeySetting("问 AI", true);
utools.redirectAiModelsSetting()跳转(前往) uTools 自定义 AI 模型设置界面，可引导用户自定义 AI 模型，一次配置全平台通用

类型定义ts
function redirectAiModelsSetting(): void;
示例代码js
utools.redirectAiModelsSetting();
