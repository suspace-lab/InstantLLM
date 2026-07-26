# AI

> 来源：https://www.u-tools.cn/docs/developer/utools-api/ai.html
> 抓取日期：2026-07-26

AI调用 AI 大模型能力，支持 Function Calling

utools.ai(option[, streamCallback])调用 AI

类型定义流式调用
非流式调用
ts
function ai(option: AiOption, streamCallback: (chunk: Message) => void): PromiseLike<void>;
option: Ai 选项
streamCallback: 流式调用函数 (可选)
返回定制的 PromiseLike
AiOption 类型定义
Message 类型定义
Tool 类型定义

PromiseLike 类型定义

PromiseLike 是 Promise 的扩展类型，包含 abort() 函数

默认情况下，你可以单纯把它当作 Promise 来使用，但是扩展了 abort() 函数，可以让你在调用 AI 过程中，执行 abort() 中止调用。

ts
interface PromiseLike<T> extends Promise<T> {
  abort(): void;
}
PromiseLike 字段说明abort()
中止 AI 调用
示例代码AI 对话流式调用
非流式调用
js
const messages = [
  {
    role: "system",
    content:
      "你是一个英文翻译专家，将用户的任何内容都翻译成英文，翻译结果要符合英文语言习惯",
  },
  {
    role: "user",
    content: "uTools 是一种高效工作方式",
  },
];

await utools.ai({ messages }, (chunk) => {
  console.log(chunk);
});
Function Calling 调用WARNING

Function Calling 功能调用的函数必须挂到 window 对象上，例如：window.getSystemInfo

App.jsx
preload.js
js
const messages = [
  {
    role: "user",
    content: "我电脑的 CPU 是什么，内存多大",
  },
];
const tools = [
  {
    type: "function",
    function: {
      name: "getSystemInfo",
      description: "获取用户的电脑信息",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

// 流式调用
await utools.ai({ messages, tools }, (delta) => {
  console.log(delta);
});
// 非流式调用
const result = await utools.ai({ messages, tools });
console.log(result.content);
utools.allAiModels()获取所有可用 AI 模型

类型定义ts
function allAiModels(): Promise<AiModel[]>;
在 Promise 内返回 AiModel 数组
AiModel 类型定义AiModel 类型定义
示例代码js
const models = await utools.allAiModels();
console.log(models);
