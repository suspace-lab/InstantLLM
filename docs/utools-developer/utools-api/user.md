# 用户

> 来源：https://www.u-tools.cn/docs/developer/utools-api/user.html
> 抓取日期：2026-07-26

用户通过用户接口，可以获取到用户的基本信息、临时 token 等。

utools.getUser()获取当前登录的用户信息，包括头像、昵称等。

类型定义ts
function getUser(): UserInfo | null;
getUser 登录时返回用户信息，未登录时返回 null
UserInfo 类型定义
示例代码js
const user = utools.getUser();
if (user) {
  console.log(user);
}
utools.fetchUserServerTemporaryToken()获取用户服务端临时令牌。

类型定义ts
function fetchUserServerTemporaryToken(): Promise<TempToken>;
TempToken 类型定义
示例代码js
const { token, expire_at } = await utools.fetchUserServerTemporaryToken();
console.log(token);
console.log(expire_at);
