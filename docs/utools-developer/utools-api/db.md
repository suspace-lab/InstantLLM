# 本地数据库

> 来源：https://www.u-tools.cn/docs/developer/utools-api/db.html
> 抓取日期：2026-07-26

本地数据库uTools 提供了本地数据库的 API，通过它可以实现一些简单的数据存储和读取。

它可以很方便的使用，数据存储在本地计算机系统，如果用户开启数据同步，可备份到 uTools 服务端同时可在用户的多个设备间实现秒级同步。

uTools 的插件是一个轻型的应用程序，在没有远端服务器提供数据存储，提供本地数据持久化存储至关重要。

注意

在多个设备编辑同一个数据库文档时，将产生冲突，数据库会统一选择一个版本作为最终版本，为了尽可能避免冲突，应该将内容合理的分散在多个文档，而不是都存放在一个数据库文档中。

警告 - 请避免将高频变化的临时性数据写入同步数据库。

反复创建、删除、修改文档会导致同步过程中产生大量变更记录，增加冲突检测、版本确认和数据传输次数，会严重影响用户的同步速度和使用体验。

以下类型的数据请勿写入同步 DB，否则将下架插件：

临时性数据：缓存数据、运行状态、窗口状态、临时配置、中间计算结果等；

高频变化数据：日志、调试信息、访问记录、统计计数、实时状态等；

剪贴板相关数据：剪贴板历史、剪贴板监听结果、临时复制内容等；

系统监听产生的数据：文件监听事件、文件变化记录、其他程序自动监听变化写入等；

用户操作轨迹数据：鼠标位置、光标位置、滚动位置等；

自动生成数据：缩略图、索引缓存、搜索缓存、临时元数据等；

可通过本地重新生成的数据：任何丢失后可以通过重新计算、扫描或下载恢复的数据，不应进入同步数据库。

同步 DB 应只保存用户明确创建、需要跨设备同步、且具有长期价值的数据，例如：

用户创建的文档、笔记、收藏等核心内容；

用户主动修改的配置；

需要在多设备之间保持一致的数据。

如果某类数据需要记录，请优先考虑：

存储在本地文件中；

基于特定情况事件出现再写入，而不是任何变化实时写入；

采用聚合、压缩后的结果数据，而不是保存每一次变化；

原则：同步 DB 只存储“用户数据”，不要存储“程序运行数据”。任何高频、临时、可恢复的数据写入同步 DB，都会降低同步性能。

utools.db.put(doc) / utools.db.promises.put(doc)创建或更新数据库文档，文档内容不超过 1M

类型定义同步版本
异步版本
ts
function put(doc: DbDoc): DbResult;
doc 文档对象
DbDoc 类型定义
DbResult 类型定义
示例代码同步版本
异步版本
ts
// 新建文档
const doc = {
  _id: "test/doc-1",
  a: "value 1",
  b: "value 2"
}
let result = utools.db.put(doc);
if (result.ok) {
  // 保存成功, 更新文档版本
  doc._rev = result.rev;
} else if (result.error) {
  // 保存出错，打印错误原因
  console.log(result.message);
}

// 修改文档
doc.a = "updated value 1";
doc.b = "updated value 2";
result = utools.db.put(doc);
if (result.ok) {
  // 保存成功, 更新文档版本
  doc._rev = result.rev;
} else if (result.error) {
  // 保存出错，打印错误原因
  console.log(result.message);
}
utools.db.get(id) / utools.db.promises.get(id)根据文档 ID id 获取文档，不存在则返回 null

类型定义同步版本
异步版本
ts
function get(id: string): DbDoc | null;
id 文档 ID
DbDoc 参考 DbDoc 类型定义
示例代码同步版本
异步版本
ts
// 获取文档
const doc = utools.db.get("test/doc-1");
console.log(doc);
if (doc) {
  // 修改文档
  doc.c = 123;
  result = utools.db.put(doc);
  if (result.ok) {
    // 保存成功, 更新文档版本
    doc._rev = result.rev;
  } else if (result.error) {
    // 保存出错，打印错误原因
    console.log(result.message);
  }
}
utools.db.remove(doc) / utools.db.promises.remove(doc)删除数据库文档，可以通过文档对象或者文档 id 删除

类型定义同步版本
异步版本
ts
function remove(doc: DbDoc): DbResult;
function remove(id: string): DbResult;
doc 文档对象
id 文档 ID
DBResult 参考 DbResult 类型定义
示例代码同步版本
异步版本
ts
// 删除文档
const doc = utools.db.get("test/doc-1");
if (doc) {
  const result = utools.db.remove(doc);
  if (result.ok) {
    console.log("删除成功");
  } else if (result.error) {
    // 删除失败，打印错误原因
    console.log(result.message);
  }
}

// 根据文档 ID 删除文档
const result = utools.db.remove("test/doc-1");
if (result.ok) {
  console.log("删除成功");
} else if (result.error) {
  // 删除失败，打印错误原因
  console.log(result.message);
}
utools.db.bulkDocs(docs) / utools.db.promises.bulkDocs(docs)批量创建或更新数据库文档

类型定义同步版本
异步版本
ts
function bulkDocs(docs: DbDoc[]): DbResult[];
docs 文档对象数据
DbDoc 参考 DbDoc 类型定义
DbResult 参考 DbResult 类型定义
示例代码同步版本
异步版本
ts
// 批量创建文档
const docs = [
  { _id: "test/doc-2", a: "a 2222222", b: "b 2222222" },
  { _id: "test/doc-3", b: "a 3333333", b: "b 3333333" }
];
const results = utools.db.bulkDocs(docs);
results.forEach(ret => {
  // 更新文档版本
  if (ret.ok) {
    docs.find(x => x._id === ret.id)?._rev = ret.rev;
  }
})
utools.db.allDocs([idStartsWith]) / utools.db.promises.allDocs([idStartsWith])筛选获取插件应用文档数组，参数为字符串则匹配文档 ID 前缀来过滤。参数为数组则查找数组内 id 对应的文档。不传参数则返回所有文档。

类型定义同步版本
异步版本
ts
function allDocs(idStartsWith?: string): DbDoc[];
function allDocs(ids: string[]): DbDoc[];
idStartsWith 文档 ID 前缀
ids 文档 ID 数组
DbDoc 参考 DbDoc 类型定义
示例代码同步版本
异步版本
ts
// 获取所有 id 以 "test/" 作为前缀的文档
const docs1 = utools.db.allDocs("test/");
// 根据 id 数组获取对应文档数组
const docs2 = utools.db.allDocs(["test/doc-2", "test/doc-3"]);
// 获取插件应用所有文档
const docs3 = utools.db.allDocs();
console.log(docs1, docs2, docs3)
utools.db.postAttachment(id, attachment, type) / utools.db.promises.postAttachment(id, attachment, type)存储附件到新文档，附件只能被创建不能被更新，创建的附件最大不超过 10M

类型定义同步版本
异步版本
ts
function postAttachment(id: string, attachment: Buffer | Uint8Array, type: string): DbResult;
id 文档 ID
attachment 附件 Buffer
type 为附件类型，参考 mime/type，比如 image/png、text/plain 。
DbResult 参考 DbResult 类型定义
示例代码同步版本
异步版本
ts
const fileBuffer = fs.readFileSync("/path/to/test.png");
const result = utools.db.postAttachment("test-image-file", fileBuffer, "image/png");
if (result.ok) {
  console.log("附件存储成功");
} else if (result.error) {
  // 存储失败，打印错误原因
  console.log(result.message);
}
utools.db.getAttachment(id) / utools.db.promises.getAttachment(id)获取附件，不存在返回 null

类型定义同步版本
异步版本
ts
function getAttachment(id: string): Uint8Array;
id 附件文档 ID
示例代码同步版本
异步版本
ts
const buf = utools.db.getAttachment("test-image-file");
if (buf) {
  fs.writeFileSync(utools.getPath('downloads') + "/test.png", buf);
}
utools.db.getAttachmentType(id) / utools.db.promises.getAttachmentType(id)获取附件类型

类型定义同步版本
异步版本
ts
function getAttachmentType(id: string): string;
id 附件文档 ID
示例代码同步版本
异步版本
ts
const type = utools.db.getAttachmentType("test-image-file");
console.log("附件类型为", type);
utools.db.replicateStateFromCloud() / utools.db.promises.replicateStateFromCloud()云端同步数据到本地的状态，该 API 是解决在某些环境下需要判断数据是否从云端复制完成。

类型定义同步版本
异步版本
ts
function replicateStateFromCloud(): State;
State 类型定义
示例代码同步版本
异步版本
ts
const state = utools.db.replicateStateFromCloud();
if (state === 1) {
  console.log("数据从云端拉取同步中...");
} else {
  console.log("数据已从云端同步完成");
}
dbStoragedbStorage 是基于本地数据库基础上，封装的一套类似 LocalStorage 的 API，通过键值对形式存储数据，可以快速存取数据。

utools.dbStorage.setItem(key, value)存储一个键值对数据，若键已存在，则覆盖它的值。

类型定义ts
function setItem(key: string, value: any): void;
key 键值
value 值
示例代码js
utools.dbStorage.setItem("key", "value");
utools.dbStorage.getItem(key)获取一个键值对数据。

类型定义ts
function getItem(key: string): any;
key 键值
示例代码js
const value = utools.dbStorage.getItem("key");
console.log(value);
utools.dbStorage.removeItem(key)删除一个键值对数据。

类型定义ts
function removeItem(key: string): void;
key 键值
示例代码js
utools.dbStorage.removeItem("key");
dbCryptoStoragedbCryptoStorage 是基于 本地数据库 基础上，封装的一套类似 LocalStorage 的 API，通过键值对形式加密存储数据。

utools.dbCryptoStorage.setItem(key, value)存储一个键值对数据，若键已存在，则覆盖它的值。

类型定义ts
function setItem(key: string, value: any): void;
key 键值
value 要加密存储的值
示例代码js
utools.dbCryptoStorage.setItem("key", "value will encrypt");
utools.dbCryptoStorage.getItem(key)获取一个键值对数据。

类型定义ts
function getItem(key: string): any;
key 键值
示例代码js
const value = utools.dbCryptoStorage.getItem("key");
console.log(value);
utools.dbCryptoStorage.removeItem(key)删除一个键值对数据。

类型定义ts
function removeItem(key: string): void;
key 键值
示例代码js
utools.dbCryptoStorage.removeItem("key");
