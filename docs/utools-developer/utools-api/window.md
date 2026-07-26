# 窗口

> 来源：https://www.u-tools.cn/docs/developer/utools-api/window.html
> 抓取日期：2026-07-26

窗口用来实现一些跟 uTools 窗口相关的功能

utools.hideMainWindow(isRestorePreWindow)执行该方法将会隐藏 uTools 主窗口，包括此时正在主窗口运行的插件应用，分离的插件应用不会被隐藏。

类型定义ts
function hideMainWindow(isRestorePreWindow?: boolean): boolean;
isRestorePreWindow表示是否焦点回归到前面的活动窗口，默认 true
示例代码js
utools.hideMainWindow();
utools.showMainWindow()执行该方法将会显示 uTools 主窗口，包括此时正在主窗口运行的插件应用。

类型定义ts
function showMainWindow(): boolean;
示例代码js
utools.showMainWindow();
utools.setExpendHeight(height)设置插件应用在主窗口中的高度，单位为像素。

类型定义ts
function setExpendHeight(height: number): boolean;
height 插件应用高度
示例代码js
utools.setExpendHeight(300);
utools.setSubInput(onChange[, placeholder[, isFocus]])设置子输入框，进入插件应用后，原本 uTools 的搜索条主输入框将会变成子输入框，子输入框可以为插件应用所使用。

类型定义ts
function setSubInput(onChange: (details: { text: string }) => void, placeholder?: string, isFocus?: boolean): boolean;
onChange: 输入框内容变化时的回调函数
placeholder: 输入框占位符
isFocus: 是否自动聚焦，默认为 true
示例代码js
utools.setSubInput(({ text }) => {
  console.log(text);
}, "搜索");
utools.removeSubInput()移除子输入框。

类型定义ts
function removeSubInput(): boolean;
示例代码js
utools.removeSubInput();
utools.setSubInputValue(text)直接对子输入框的值进行设置。

类型定义ts
function setSubInputValue(text: string): boolean;
text 子输入框赋值的文本
示例代码js
utools.setSubInputValue("hello world");
utools.subInputFocus()聚焦子输入框。

类型定义ts
function subInputFocus(): boolean;
示例代码js
utools.subInputFocus();
utools.subInputBlur()子输入框失去焦点，插件应用获得焦点

类型定义ts
function subInputBlur(): boolean;
示例代码js
utools.subInputBlur();
utools.subInputSelect()子输入框获得焦点并选中子输入框的内容

类型定义ts
function subInputSelect(): boolean;
示例代码js
utools.subInputSelect();
utools.outPlugin([isKill])退出插件应用，默认将插件应用隐藏后台。

类型定义ts
function outPlugin(isKill?: boolean): boolean;
isKill 为 true 时，将结束运行插件应用(杀死进程)
示例代码js
utools.outPlugin();
utools.redirect(label[, payload])跳转到另一个插件应用，并可以携带匹配指令的内容，如果插件应用不存在，则跳转到插件应用市场进行下载。

类型定义ts
function redirect(label: string | [string, string], payload?: any): boolean;
label 为 string 时参数为指令名称。若传递数组，则第一个元素为插件应用名称，第二个元素为指令名称
只传递指令名称，底座会查找所有拥有该指令的插件应用，如果只查找到一个插件应用则直接打开，多个则让用户选择打开，未找到将跳转至插件应用市场并搜索该指令名称
传递数组，即包含插件应用名称和指令名称，底座将定位到该插件应用并打开对应指令，若插件应用未下载，将跳转至插件应用市场下载再打开。
payload 跳转「功能指令」该参数设为空。若跳转「匹配指令」则该参数必须为指令可匹配的内容
示例代码js
// 跳转到插件应用「聚合翻译」并翻译内容
utools.redirect(["聚合翻译", "翻译"], "hello world");

// 找到 “翻译” 指令，并自动跳转到对应插件应用
utools.redirect("翻译", "hello world");

// 跳转到插件应用「OCR 文字识别」并识别图片中文字
utools.redirect(["OCR 文字识别", "OCR 文字识别"], {
  type: "img",
  data: "data:image/png;base64,", // base64
});

// 跳转到插件应用「JSON 编辑器」查看 Json 文件
utools.redirect(["JSON 编辑器", "Json"], {
  type: "files",
  data: "/path/to/test.json", // 支持数组
});
utools.showOpenDialog(options)弹出文件选择框

类型定义ts
function showOpenDialog(options: OpenDialogOptions): string[] | undefined;
OpenDialogOptions 与Electron showOpenDialogSync#options 一致
返回文件路径数组。用户取消则返回空
示例代码js
const files = utools.showOpenDialog({
  filters: [{ name: "plugin.json", extensions: ["json"] }],
  properties: ["openFile"],
});

console.log(files);
utools.showSaveDialog(options)弹出文件保存框

类型定义ts
function showSaveDialog(options: SaveDialogOptions): string | undefined;
SaveDialogOptions 与Electron showSaveDialogSync#options 一致
返回选择的文件夹路径。用户取消则返回空
示例代码js
const savePath = utools.showSaveDialog({
  title: "保存位置",
  defaultPath: utools.getPath("downloads"),
  buttonLabel: "保存",
});
console.log(savePath);
utools.findInPage(text[, options])在当前页面中查找文本

类型定义ts
function findInPage(text: string, options?: FindInPageOptions): void;
text 查找的文本
FindInPageOptions 与Electron webContents.findInPage#options 一致
示例代码js
utools.findInPage("hello world");
utools.stopFindInPage(action)停止查找，与findInPage 配合使用

类型定义ts
function stopFindInPage(
  action: "clearSelection" | "keepSelection" | "activateSelection"
): void;
action: clearSelection 清除选中文本，keepSelection 保留选中文本，activateSelection 激活选中文本，默认值为 clearSelection
示例代码js
utools.stopFindInPage("clearSelection");
utools.startDrag(filePath)从插件中拖拽文件到其他窗口，拖拽产生一系列原生文件

类型定义ts
function startDrag(filePath: string | string[]): void;
filePath 是文件路径，也可以是文件路径数组
示例代码js
utools.startDrag("/path/to/abc.txt");
utools.startDrag(["/path/to/1.txt", "/path/to/2.txt"]);
utools.createBrowserWindow(url[, options][, callback])创建一个独立窗口

类型定义ts
function createBrowserWindow(url: string, options: BrowserWindowConstructorOptions, callback?: Function): BrowserWindow;
url 相对路径的 html 文件
options 参数参考 Electron 的 BrowserWindowConstructorOptions。注意：preload 配置也是相对路径。
callback 在页面加载完成后调用
返回的 BrowserWindow 由 uTools 定制，大部分的函数和属性都是继承 Electron 的 BrowserWindow。注意：不包含 BrowserWindow 和 webContents 的实例事件。
示例代码主窗口
独立窗口 preload.js
js
const win = utools.createBrowserWindow(
  "test.html",
  {
    show: false,
    title: "测试窗口",
    webPreferences: {
      preload: "test_preload.js",
    },
  },
  () => {
    // 显示
    win.show();
    // 置顶
    win.setAlwaysOnTop(true);
    // 窗口全屏
    win.setFullScreen(true);
    // 向子窗口发送消息
    win.webContents.send("ping", "test");
    // 执行脚本
    win.webContents.executeJavaScript('fetch("https://jsonplaceholder.typicode.com/users/1").then(resp => resp.json())').then((result) => {
      console.log(result); // Will be the JSON object from the fetch call
    });
  }
);
js
// 创建全屏透明置顶窗口，可用于做一些屏幕特效或拖动区域截取屏幕等功能
function createFullScreenTransparentWindow () {
  const cursorPoint = window.utools.getCursorScreenPoint()
  const currentDisplay = window.utools.getDisplayNearestPoint(cursorPoint)
  const displayBounds = currentDisplay.bounds
  const fullscreenable = window.utools.isWindows()
  const regionWindow = window.utools.createBrowserWindow('foo.html?params=', {
    show: true,
    x: displayBounds.x,
    y: displayBounds.y,
    width: displayBounds.width,
    height: displayBounds.height,
    backgroundColor: '#00000000', // 如果要接收鼠标事件请设置为 'rgba(255,255,255,0.01)',
    thickFrame: false,
    resizable: false,
    fullscreenable,
    fullscreen: fullscreenable,
    minimizable: false,
    maximizable: false,
    movable: false,
    autoHideMenuBar: true,
    frame: false,
    transparent: true,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    roundedCorners: false,
    hasShadow: false,
    webPreferences: {
      preload: 'foo_preload.js'
    }
  })
  try { regionWindow.setAlwaysOnTop(true, 'screen-saver') } catch {}
}
主窗口 ↔ 独立窗口通信说明主窗口：通过 API utools.createBrowserWindow(...) 创建独立窗口的进程，通常为插件应用主进程。

核心规则独立窗口 → 主窗口：只能用 utools.sendToParent
主窗口 → 独立窗口：只能用 win.webContents.send
消息接收：统一使用 ipcRenderer.on
主窗口 → 独立窗口发送（主窗口）

js
const win = utools.createBrowserWindow('foo.html')
win.webContents.send('channelName', { foo: 'bar' })

接收（独立窗口 preload）

js
const { ipcRenderer } = require('electron')
ipcRenderer.on('channelName', (event, data) => { })
独立窗口 → 主窗口发送（独立窗口）

js
utools.sendToParent('channelName', { foo: 'bar' })

接收（主窗口 preload）

js
const { ipcRenderer } = require('electron')
ipcRenderer.on('channelName', (event, data) => { })
独立窗口关闭方式1. 独立窗口自行关闭js
window.close()

注意：窗口必须在创建时设置可关闭 closeable: true （utools.createBrowserWindow('test.html', { closeable: true })）

2. 由主窗口关闭独立窗口发送关闭请求，主窗口接收并执行关闭

独立窗口
主窗口
js
utools.sendToParent('close')
utools.sendToParent(channel[, ...args])发送消息到父窗口

类型定义ts
function sendToParent(channel: string, ...args: any[]): void;
channel 消息通道名称
示例代码js
// 通过 utools.createBrowserWindow 创建的窗口调用
utools.sendToParent("pong", "hello", 123);
utools.getWindowType()获取当前窗口类型, 'main' 主窗口、'detach' 分离窗口、'browser' 由 createBrowserWindow 创建的窗口

类型定义ts
function getWindowType(): "main" | "detach" | "browser";
示例代码js
utools.onPluginEnter(({ code, type, payload }) => {
  if (utools.getWindowType() === "main") {
    utools.showNotification("当前窗口为主窗口");
  }
});
utools.isDarkColors()获取是否深色主题

类型定义ts
function isDarkColors(): boolean;
示例代码js
utools.onPluginEnter(({ code, type, payload }) => {
  document.body.className = utools.isDarkColors() ? "dark-mode" : "";
});

推荐

更推荐 web 原生方式判断

js
  let theme
  // 是否深色主题
  const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  theme = isDark ? 'dark' : 'light'
  // 监听主题切换
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
    theme = e.matches ? 'dark' : 'light'
  })
