# 基础文档

> 来源：https://www.u-tools.cn/docs/developer/docs.html
> 抓取日期：2026-07-26

基础文档插件应用目录结构一个插件应用应该包含哪些文件，了解插件应用项目的文件目录结构

plugin.json 配置插件应用基础配置文件 plugin.json 配置说明

认识 preloadplugin.json 配置的 preload js 文件可以调用 Node.js API 的本地原生能力和 Electron 渲染进程 API

使用 Node.jspreload js 文件遵循 CommonJS 规范，通过 require 引入 Node.js (16.x 版本) 模块




API 文档事件你可以根据需要，事先传递一些回调函数给这些事件，uTools 会在对应事件被触发时调用它们

窗口用来实现一些跟 uTools 窗口相关的功能

复制执行复制文本、图像、文件(夹)

输入向系统窗口粘贴文本、图片、文件及向系统窗口输入文本

系统弹出通知、打开文件、在资源管理器中显示文件...

屏幕取色、截图、及获取屏幕信息

用户通过用户接口，可以获取到用户的基本信息、临时 token 等

动态指令动态控制插件应用的功能指令

模拟按键模拟用户的键盘与鼠标按键操作

AI调用 AI 能力，支持 Function Calling

FFmpegFFmpeg 以独立扩展的方式集成到 uTools, 可直接调用 FFmpeg

本地数据库数据存储(离线优先，支持云备份&同步)

dbStorage基于 本地数据库 基础上，封装的一套类 localStorage API

dbCryptoStorage基于 本地数据库 数据加密存储, dbStorage 加密存储版本

可编程浏览器uTools browser 简称 ubrowser，是根据 uTools 的特性，量身打造的一个可编程浏览器

ubrowser 管理用于管理 ubrowser 的实例对象，以及设置 ubrowser 的代理对象等

团队应用团队版插件应用相关的接口

用户付费插件应用接入增值付费

服务端 API服务端使用 uTools 相关的一些接口。
