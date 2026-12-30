/**
 * @file imdb_lookup.js
 * @desc 通过 TMDB 官方 API 查询剧集 / 电影的 IMDb ttID。支持中英文名称，兼容 Loon、Surge、Quantumult X 及 Node.js。
 *       需要配置免费的 TMDB API Key (v3) 或 Read Access Token (v4)：https://www.themoviedb.org/settings/api
 */

// ================= [使用说明] =================
// 1. Loon / Surge 参数 (Argument) 格式支持：
//    - 键值对格式：Title=最后生还者, Year=2023, TmdbApiKey=你的Key
//    - 快捷格式：最后生还者 @ 2023（TMDB Key 可从 BoxJS 键 imdb_lookup_tmdb_key 或下方 MANUAL_CONFIG 读取）
//
// 2. Quantumult X：
//    - 订阅 lunanfo.boxjs.json，在 BoxJS 的「IMDb ID 查询」中填入 TMDB API Key、名称与年份后手动运行。
//
// 3. Node.js 命令行：
//    - TMDB_API_KEY=你的Key node Scripts/imdb_lookup.js "最后生还者" "2023"
// ===============================================

// ================= [用户配置区] =================
const MANUAL_CONFIG = {
    tmdbApiKey: "",      // TMDB API Key (v3) 或 Read Access Token (v4)
    title: "最后生还者",  // 剧集 / 电影名称 (支持中英文)
    year: "2023"         // 发行年份 (可选，不填请留空 "")
};
// ===============================================

(function () {
    // --- 环境检测与适配 ---
    const isLoon = typeof $loon !== "undefined";
    const isQX = typeof $task !== "undefined" && typeof $httpClient === "undefined";
    const isSurge = typeof $httpClient !== "undefined" && !isLoon;
    const isNode = typeof process !== "undefined" && !isLoon && !isSurge && !isQX;

    let _argument = {};
    let _httpClient = null;
    let _notification = null;
    let _done = null;

    function storeRead(key) {
        try {
            if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.valueForKey === "function") {
                return $prefs.valueForKey(key);
            }
            if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function") {
                return $persistentStore.read(key);
            }
        } catch (e) { }
        return "";
    }

    if (isNode) {
        const nodeArgs = process.argv.slice(2);
        const hasCliTitle = !!(nodeArgs[0] && String(nodeArgs[0]).trim());
        _argument = {
            Title: hasCliTitle ? String(nodeArgs[0]).trim() : MANUAL_CONFIG.title,
            Year: hasCliTitle ? String(nodeArgs[1] || "").trim() : MANUAL_CONFIG.year,
            TmdbApiKey: String(nodeArgs[2] || process.env.TMDB_API_KEY || MANUAL_CONFIG.tmdbApiKey || "").trim()
        };
        const https = require('https');
        _httpClient = {
            get: (options, callback) => {
                https.get(options.url, { headers: options.headers }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => callback(null, { status: res.statusCode }, data));
                }).on('error', (err) => callback(err));
            }
        };
        _notification = { post: (t, s, m) => console.log(`\n🔔 [通知] ${t} - ${s}: ${m}`) };
        _done = () => { process.exit(); };
    } else if (isQX) {
        _httpClient = {
            get: (options, callback) => {
                $task.fetch({ url: options.url, method: "GET", headers: options.headers }).then(
                    (res) => callback(null, { status: Number(res.statusCode || res.status || 0) }, res.body || ""),
                    (err) => callback(err && (err.error || err.message || err))
                );
            }
        };
        _notification = {
            post: (t, s, m) => {
                if (typeof $notify === "function") $notify(t, s, m);
            }
        };
        _done = (obj) => {
            if (typeof $done === "function") $done(obj || {});
        };

        const rawBoxTitle = storeRead("imdb_lookup_title");
        const rawBoxYear = storeRead("imdb_lookup_year");
        const rawBoxKey = storeRead("imdb_lookup_tmdb_key");
        const boxTitle = rawBoxTitle ? String(rawBoxTitle).trim() : "";
        if (boxTitle) {
            _argument.Title = boxTitle;
            _argument.Year = rawBoxYear !== undefined && rawBoxYear !== null ? String(rawBoxYear).trim() : "";
        } else {
            _argument.Title = MANUAL_CONFIG.title;
            _argument.Year = MANUAL_CONFIG.year;
        }
        _argument.TmdbApiKey = String(rawBoxKey || MANUAL_CONFIG.tmdbApiKey || "").trim();
    } else {
        _httpClient = $httpClient;
        _notification = $notification;
        _done = $done;

        // 解析 Loon/Surge 传参
        let fromArg = false;
        if (typeof $argument !== 'undefined' && $argument !== null) {
            if (typeof $argument === 'string') {
                if ($argument.includes('=')) {
                    // 模式 A：Key=Value 格式
                    $argument.split(/[&,]/).forEach(item => {
                        const idx = item.indexOf('=');
                        if (idx === -1) return;
                        const key = item.slice(0, idx).trim();
                        const val = item.slice(idx + 1).trim();
                        if (key) _argument[key] = val;
                    });
                } else if ($argument.trim().length > 0) {
                    // 模式 B：纯字符串格式 "剧名 @ 年份"
                    let [title, year] = $argument.split('@').map(s => s.trim());
                    _argument.Title = title || "";
                    _argument.Year = year || "";
                }
                fromArg = !!(_argument.Title || _argument.title);
            } else if (typeof $argument === 'object' && Object.keys($argument).length > 0) {
                // 模式 C：Loon 对象模式
                _argument = Object.assign({}, $argument);
                fromArg = !!(_argument.Title || _argument.title);
            }
        }

        if (!fromArg) {
            const rawBoxTitle = storeRead("imdb_lookup_title");
            const rawBoxYear = storeRead("imdb_lookup_year");
            const boxTitle = rawBoxTitle ? String(rawBoxTitle).trim() : "";
            if (boxTitle) {
                _argument.Title = boxTitle;
                _argument.Year = rawBoxYear !== undefined && rawBoxYear !== null ? String(rawBoxYear).trim() : "";
            } else {
                _argument.Title = MANUAL_CONFIG.title;
                _argument.Year = MANUAL_CONFIG.year;
            }
        }

        const argKey = _argument.TmdbApiKey || _argument.tmdbApiKey || _argument.tmdb_api_key || _argument.api_key || _argument.ApiKey || "";
        _argument.TmdbApiKey = String(argKey || storeRead("imdb_lookup_tmdb_key") || MANUAL_CONFIG.tmdbApiKey || "").trim();
    }

    // --- 核心逻辑 ---
    const searchName = String(_argument.Title !== undefined ? _argument.Title : (_argument.title || "")).trim();
    const searchYear = String(_argument.Year !== undefined ? _argument.Year : (_argument.year || "")).trim();
    const tmdbApiKey = String(_argument.TmdbApiKey || "").trim();

    console.log("\n" + "=".repeat(15) + " IMDb ID 查询 (TMDB) " + "=".repeat(15));
    console.log(`[参数接收] 名称: "${searchName}", 年份: "${searchYear}"`);

    if (!searchName) {
        console.log("❌ 错误：未检测到有效名称");
        if (_notification) _notification.post("IMDb ID 查询", "参数缺失", "请配置剧集或电影名称");
        _done({}); return;
    }

    if (!tmdbApiKey) {
        console.log("❌ 错误：未配置 TMDB API Key");
        if (_notification) _notification.post("IMDb ID 查询", "缺少 TMDB API Key", "请在 BoxJS 或参数中填写免费的 TMDB API Key / Read Access Token");
        _done({}); return;
    }

    function tmdbGet(path, queryParams, callback) {
        const isBearer = /^Bearer\s+/i.test(tmdbApiKey) || tmdbApiKey.includes('.') || tmdbApiKey.length > 48;
        const params = [];
        Object.keys(queryParams || {}).forEach((k) => {
            if (queryParams[k] !== undefined && queryParams[k] !== "") {
                params.push(`${encodeURIComponent(k)}=${encodeURIComponent(queryParams[k])}`);
            }
        });
        if (!isBearer) {
            params.push(`api_key=${encodeURIComponent(tmdbApiKey)}`);
        }

        const url = `https://api.themoviedb.org/3${path}` + (params.length ? `?${params.join('&')}` : '');
        const headers = {
            "Accept": "application/json",
            "User-Agent": "IMDbLookup/2.0"
        };
        if (isBearer) {
            headers["Authorization"] = /^Bearer\s+/i.test(tmdbApiKey) ? tmdbApiKey : `Bearer ${tmdbApiKey}`;
        }

        _httpClient.get({ url, headers }, (error, response, data) => {
            if (error) {
                callback(error);
                return;
            }
            const status = Number((response && (response.status || response.statusCode)) || 0);
            if (status !== 200) {
                callback(new Error(`HTTP ${status}`));
                return;
            }
            try {
                callback(null, JSON.parse(String(data || "{}")));
            } catch (e) {
                callback(e);
            }
        });
    }

    tmdbGet("/search/multi", {
        query: searchName,
        language: "zh-CN",
        include_adult: "false"
    }, (error, searchData) => {
        if (error) {
            console.log("❌ TMDB 搜索失败: " + (error.message || error));
            if (_notification) _notification.post("IMDb ID 查询", "搜索失败", String(error.message || error));
            _done({}); return;
        }

        const rawResults = (searchData && Array.isArray(searchData.results) ? searchData.results : [])
            .filter(item => item && (item.media_type === "tv" || item.media_type === "movie"));

        if (rawResults.length === 0) {
            console.log("⚠️ [匹配失败] TMDB 未返回相关剧集或电影");
            if (_notification) _notification.post("IMDb ID 查询", "未找到结果", `未搜索到「${searchName}」`);
            _done({}); return;
        }

        // 如果指定了年份，优先把年份匹配的排在最前面
        const sorted = rawResults.slice().sort((a, b) => {
            if (!searchYear) return 0;
            const ya = String(a.first_air_date || a.release_date || "").slice(0, 4);
            const yb = String(b.first_air_date || b.release_date || "").slice(0, 4);
            const ma = ya === searchYear ? 1 : 0;
            const mb = yb === searchYear ? 1 : 0;
            return mb - ma;
        });

        const candidates = sorted.slice(0, 5);
        const foundResults = new Array(candidates.length);
        let remaining = candidates.length;

        candidates.forEach((item, index) => {
            const mediaType = item.media_type;
            const typeLabel = mediaType === "tv" ? "剧集" : "电影";
            const title = item.name || item.title || item.original_name || item.original_title || "未知标题";
            const year = String(item.first_air_date || item.release_date || "").slice(0, 4) || "未知年份";

            tmdbGet(`/${mediaType}/${item.id}/external_ids`, {}, (extErr, extData) => {
                const imdbId = (!extErr && extData && extData.imdb_id) ? String(extData.imdb_id).trim() : "";
                foundResults[index] = {
                    id: imdbId,
                    tmdbId: item.id,
                    type: typeLabel,
                    title,
                    year
                };

                remaining--;
                if (remaining === 0) {
                    const valid = foundResults.filter(r => r && r.id);
                    if (valid.length > 0) {
                        console.log(`✅ [提取成功] 共找到 ${valid.length} 个带 IMDb ID 的条目`);
                        const first = valid[0];
                        if (_notification) {
                            _notification.post(
                                "IMDb ID 查询",
                                `${first.title} (${first.year}) [${first.type}]`,
                                `IMDb ID: ${first.id}（共 ${valid.length} 条结果，详见日志）`
                            );
                        }
                        console.log("\n" + "*".repeat(10) + " 搜索详细结果 (前5项) " + "*".repeat(10));
                        valid.forEach((res, i) => {
                            console.log(` [${i + 1}] ${res.id} | ${res.title} (${res.year}) | ${res.type} | TMDB:${res.tmdbId}`);
                        });
                        console.log("*".repeat(36) + "\n");
                    } else {
                        console.log("⚠️ [匹配失败] 找到 TMDB 条目，但均未关联 IMDb ID");
                        if (_notification) _notification.post("IMDb ID 查询", "无 IMDb ID", `TMDB 已匹配「${searchName}」，但条目未关联 IMDb ID`);
                    }
                    console.log("=".repeat(40) + "\n");
                    _done({});
                }
            });
        });
    });
})();
