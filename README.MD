# Task

自用代理软件插件、模块、重写及脚本合集，适配 **Loon**、**Surge**、**Shadowrocket**、**Quantumult X**、**Egern**。

> [!NOTE]
> - 多数 Loon 插件（`.lpx`）采用 Loon `3.5.1(983)+` 新版脚本语法。
> - Surge 的 `.sgmodule` 模块通常可直接兼容 Shadowrocket（如有单独的 Shadowrocket 文件已另行注明）。
> - 使用前请确保已在代理软件中开启 **MitM** 并信任根证书。

---

## BoxJS 统一订阅

适用于 Quantumult X、Shadowrocket、Egern 等不支持内联参数界面的环境（包含 `Intro Merge`、`IntroDB Segments`、`Trakt Titles - App Localization`、`IMDb ID 查询`）：

```text
https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/lunanfo.boxjs.json
```

---

## 插件订阅总览

| 插件名称 | 功能简介 | Loon | Surge / Shadowrocket | Quantumult X | Egern |
| --- | --- | :---: | :---: | :---: | :---: |
| **Trakt Titles Localization** | Trakt 官方 App 标题与简介本地化（仅匹配 `Trakt` UA） | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.snippet) | [`.yaml`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.yaml) |
| **Trakt Watched Counts** | 为非 VIP 账号恢复 Infuse 中显示已看电影/剧集数量 | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.snippet) | — |
| **Intro Merge** | IntroDB 与 TheIntroDB 四模式片头片尾数据源合并/取舍 | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.snippet) | — |
| **IntroDB Auto Skip Segments** | 自定义 IntroDB 缺失剧集片头、片尾、前情及电影彩蛋时间戳 | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.snippet) | — |
| **Emby Search Type Modifier** | Emby / Infuse 搜索修饰符（`@` 电影、`$` 剧集、`＃` 列表、`!` 合集） | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.snippet) | — |
| **Unlock Infuse Adult Capture** | 解锁 Infuse 成人内容刮削 | [`.plugin`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.plugin) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.sgmodule) | [`.snippet`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.snippet) | — |
| **微信拦截跳转** | 微信拦截页自动提取目标链接并通知跳转 | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110.lpx) | [Surge](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-surge.sgmodule) / [小火箭](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-shadowrocket.sgmodule) | [`.conf`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-qx.conf) | — |
| **STTLink 签到** | STTLink 每日自动签到与获取 Cookie | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.lpx) | [`.sgmodule`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.sgmodule) | [Gallery](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.gallery.json) / [重写](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.snippet) | — |
| **IMDb ID 查询** | 通过 TMDB API 查询剧集/电影的 IMDb `ttID`（需免费 TMDB Key） | [`.lpx`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup.lpx) / [`.conf`](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup_script.conf) | — | [Gallery](https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup.gallery.json) | — |

---

## 订阅链接明细（方便复制）

### 1. Trakt Titles - App Localization
在 Trakt 官方移动端 App 中显示官方本地化标题与简介，仅匹配 `User-Agent` 为 `Trakt` 的请求，不干扰 Infuse 等其他应用。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.sgmodule
  ```
- **Quantumult X**（自定义语言请配合上方 BoxJS 订阅）
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.snippet
  ```
- **Egern**（也可直接导入上方 `.sgmodule`）
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/TraktTitleLocalization.yaml
  ```

### 2. Trakt Watched Counts
为非 VIP 账号恢复在 Infuse 中显示已看电影、剧集和电视节目的数量，仅对 Infuse 生效。

- **Loon**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.sgmodule
  ```
- **Quantumult X**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/trakt_watched_counts.snippet
  ```

### 3. Intro Merge
IntroDB 与 TheIntroDB 四模式数据源策略（`IntroDB 优先` / `TheIntroDB 优先` / `仅 IntroDB` / `仅 TheIntroDB`），支持配置 TheIntroDB API Key，默认仅对 Infuse 生效。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.sgmodule
  ```
- **Quantumult X**（参数请配合上方 BoxJS 订阅）
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/intro_merge.snippet
  ```

### 4. IntroDB Auto Skip Segments
自定义 IntroDB 中无数据剧集的片头、片尾、前情提要及电影片尾彩蛋时间戳，默认仅对 Infuse 生效。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.sgmodule
  ```
- **Quantumult X**（参数请配合上方 BoxJS 订阅）
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/IntroDB_Auto_Skip_Segments.snippet
  ```

### 5. Emby Search Type Modifier
修改 Emby / Infuse 搜索参数，使用符号指定搜索类型：`@` 电影、`$` 剧集、`＃` 播放列表、`!` 合集。使用前需将 `[MITM]` 中的 `hostname` 修改为自己的 Emby 服务器域名。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.sgmodule
  ```
- **Quantumult X**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/emby-search-modifier.snippet
  ```

### 6. Unlock Infuse Adult Capture
解锁 Infuse 成人内容刮削功能。

- **Loon**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.plugin
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.sgmodule
  ```
- **Quantumult X**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/uiac.snippet
  ```

### 7. 微信拦截跳转
微信拦截页自动提取目标链接并发送通知跳转。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110.lpx
  ```
- **Surge**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-surge.sgmodule
  ```
- **Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-shadowrocket.sgmodule
  ```
- **Quantumult X**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/weixin110-qx.conf
  ```

### 8. STTLink 签到
STTLink 每日自动签到与获取 Cookie。

- **Loon (3.5.1+)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.lpx
  ```
- **Surge / Shadowrocket**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.sgmodule
  ```
- **Quantumult X（Task Gallery）**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.gallery.json
  ```
- **Quantumult X（获取 Cookie 重写）**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/sttlink.snippet
  ```

### 9. IMDb ID 查询
通过 TMDB 官方 API 查询剧集/电影的 IMDb `ttID`（支持中英文名称，需在参数或 BoxJS 中填写免费的 TMDB API Key / Read Access Token）。

- **Loon (3.5.1+ 插件，推荐)**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup.lpx
  ```
- **Loon（脚本订阅）**
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup_script.conf
  ```
- **Quantumult X（Task Gallery）**（TMDB Key、名称与年份请配合上方 BoxJS 订阅配置后手动运行）
  ```text
  https://raw.githubusercontent.com/lunanfo/Task/main/Scripts/imdb_lookup.gallery.json
  ```
