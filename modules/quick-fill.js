// 全局 API 输入框悬浮小钥匙与智能联动快速填写模块
import {
    CHAT_COMPLETION_SOURCES,
    normalizeSource,
} from './current-config.js';

const FIELD_ROLES = {
    URL: 'url',
    KEY: 'key',
    MODEL: 'model',
};

const ROLE_LABELS = {
    [FIELD_ROLES.URL]: 'URL',
    [FIELD_ROLES.KEY]: '密钥',
    [FIELD_ROLES.MODEL]: '模型',
};

// 明确排除的酒馆非 API 输入框 ID 或选择器
const EXCLUDED_IDS = new Set([
    'send_textarea',
    'character_name_pole',
    'avatar_url_pole',
    'persona_name',
    'persona_description',
    'world_editor_search',
    'character_search_bar',
    'tag_Input',
    'group_name',
]);

const EXCLUDED_CLOSEST_SELECTOR = [
    '.api_config_settings',
    '#api-config-manager',
    '#acm-quickfill-popover',
    '#acm-quickfill-btn',
    '#send_form',
    '#chat',
].join(', ');

const ALLOWED_INPUT_TYPES = new Set([
    'text',
    'password',
    'url',
    'search',
    '',
]);

// 负向特征词（头像、图片、语音、背景、角色搜索等非 LLM API 字段）
const MEDIA_OR_IRRELEVANT_RE = /\b(avatar|image|img|icon|pic|photo|bg|background|wallpaper|music|audio|sound|voice_id|speaker|regex|lorebook|world_info|character_search|chat_search|tag_search)\b|(头像|图片|背景|壁纸|音效|音色|正则|世界书|搜索角色|搜索聊天)/i;

// 各类字段语义特征
const KEY_STRONG_RE = /\b(api[-_]?key|apikey|secret[-_]?key|access[-_]?token|auth[-_]?token|bearer|proxy[-_]?password|proxy[-_]?key|service[-_]?account|llm[-_]?key|openai[-_]?key|claude[-_]?key|gemini[-_]?key)\b|(sk-[a-z0-9]{4,}|api\s*密钥|api\s*秘钥|接口密钥|反代密码|服务账号|访问令牌)/i;
const KEY_WORD_RE = /\b(key|token|secret|password|credential)\b|(密钥|秘钥|令牌|密码|凭证)/i;

const URL_STRONG_RE = /\b(api[-_]?url|base[-_]?url|custom[-_]?url|proxy[-_]?url|reverse[-_]?proxy|server[-_]?url|llm[-_]?url|openai[-_]?url|endpoint|api[-_]?host|api[-_]?base|v1\/chat)\b|(https?:\/\/|反代地址|反代url|接口地址|api\s*地址|端点|请求地址|代理地址|服务地址|base\s*url)/i;
const URL_WORD_RE = /\b(url|proxy|host|address|server)\b|(地址|反代|代理|域名)/i;

const MODEL_STRONG_RE = /\b(model[-_]?id|model[-_]?name|custom[-_]?model|llm[-_]?model|chat[-_]?model|api[-_]?model|openai[-_]?model|claude[-_]?model|gemini[-_]?model|target[-_]?model|sub[-_]?model|summary[-_]?model)\b|(gpt-\d|claude-\d|gemini-\d|首选模型|模型名称|模型\s*id|自定义模型|选用模型)/i;
const MODEL_WORD_RE = /\b(model)\b|(模型)/i;
const SELECT_NON_MODEL_RE = /\b(source|provider|mode|type|platform|adapter|format|preset|profile|auth|region)\b|(来源|渠道|供应商|模式|类型|平台|预设|认证|区域)/i;

const API_CONTEXT_RE = /\b(api|llm|openai|claude|anthropic|gemini|vertex|makersuite|deepseek|ollama|openrouter|groq|siliconflow|chat[-_]?completion|endpoint|proxy|model|token|sub[-_]?api|secondary[-_]?api)\b|(副\s*api|辅助\s*api|自定义\s*api|接口|反代|模型|密钥|总结|翻译|记忆|连接)/i;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 24 && rect.height > 12;
}

function getDirectSignalText(el) {
    const parts = [
        el.id,
        el.name,
        el.getAttribute('placeholder'),
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.className,
    ];

    if (el.dataset) {
        for (const [k, v] of Object.entries(el.dataset)) {
            parts.push(k, v);
        }
    }

    return parts.filter(Boolean).join(' ');
}

function getNearbyLabelText(el) {
    const texts = [];

    if (el.labels && el.labels.length > 0) {
        for (const lbl of el.labels) {
            if (lbl?.textContent) texts.push(lbl.textContent.trim());
        }
    }

    if (el.id) {
        try {
            const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\"');
            const forLabel = document.querySelector(`label[for="${escapedId}"]`);
            if (forLabel?.textContent) texts.push(forLabel.textContent.trim());
        } catch {
            // 忽略非法选择器
        }
    }

    const parentLabel = el.closest('label');
    if (parentLabel) {
        const clone = parentLabel.cloneNode(true);
        clone.querySelectorAll('input, select, textarea, button').forEach(n => n.remove());
        const t = clone.textContent?.trim();
        if (t && t.length <= 60) texts.push(t);
    }

    // 检查紧邻的前置标题/标签节点
    let prev = el.previousElementSibling;
    if (!prev && el.parentElement) {
        const parentPrev = el.parentElement.previousElementSibling;
        if (parentPrev && parentPrev.children.length <= 2) {
            prev = parentPrev;
        }
    }
    if (prev && /^(LABEL|SPAN|DIV|B|STRONG|SMALL|P|H[1-6])$/.test(prev.tagName)) {
        const t = prev.textContent?.trim();
        if (t && t.length <= 60) texts.push(t);
    }

    return texts.join(' ');
}

function getContainerContextText(el) {
    const chunks = [];
    let cur = el.parentElement;
    let depth = 0;

    while (cur && cur !== document.body && depth < 4) {
        if (cur.id) chunks.push(cur.id);
        if (typeof cur.className === 'string' && cur.className) chunks.push(cur.className);
        const heading = cur.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > .inline-drawer-header');
        if (heading?.textContent) {
            const ht = heading.textContent.trim();
            if (ht.length <= 60) chunks.push(ht);
        }
        cur = cur.parentElement;
        depth++;
    }

    return chunks.join(' ');
}

/**
 * 识别目标表单控件属于哪类 API 字段：'url' | 'key' | 'model' | null
 * allowSelect: 整套联动填充时允许匹配相邻的模型 <select>，聚焦触发小钥匙时仅针对文本输入控件
 */
export function detectFieldRole(el, { allowSelect = false } = {}) {
    if (!el || !(el instanceof HTMLElement)) return null;
    if (el.disabled || el.readOnly) return null;
    if (el.id && EXCLUDED_IDS.has(el.id)) return null;
    if (el.closest(EXCLUDED_CLOSEST_SELECTOR)) return null;

    const tag = el.tagName;
    const isSelect = tag === 'SELECT';
    const isTextarea = tag === 'TEXTAREA';
    const isInput = tag === 'INPUT';

    if (!isInput && !isTextarea && !(allowSelect && isSelect)) return null;

    if (isInput) {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (!ALLOWED_INPUT_TYPES.has(type)) return null;
    }

    // 排除多行大段提示词/正文编辑框（但允许短小的密钥/JSON/URL 文本框）
    if (isTextarea) {
        const rows = Number(el.getAttribute('rows') || 0);
        if (rows > 5) return null;
    }

    const directText = getDirectSignalText(el);
    const labelText = getNearbyLabelText(el);
    const fieldText = `${directText} ${labelText}`.trim();

    if (MEDIA_OR_IRRELEVANT_RE.test(fieldText)) {
        return null;
    }

    // <select> 仅在明确为模型选择框时参与整套联动回填
    if (isSelect) {
        if (SELECT_NON_MODEL_RE.test(fieldText)) return null;
        if (MODEL_STRONG_RE.test(fieldText) || MODEL_WORD_RE.test(fieldText)) {
            return FIELD_ROLES.MODEL;
        }
        return null;
    }

    const isPassword = isInput && (el.getAttribute('type') || '').toLowerCase() === 'password';
    const contextText = getContainerContextText(el);
    const hasApiContext = API_CONTEXT_RE.test(fieldText) || API_CONTEXT_RE.test(contextText);

    // 1. 强特征优先匹配
    if (URL_STRONG_RE.test(fieldText)) return FIELD_ROLES.URL;
    if (KEY_STRONG_RE.test(fieldText)) return FIELD_ROLES.KEY;
    if (MODEL_STRONG_RE.test(fieldText)) return FIELD_ROLES.MODEL;

    // 2. 密码框在酒馆与扩展设置中几乎均为 API Key 或反代密码
    if (isPassword) {
        return FIELD_ROLES.KEY;
    }

    // 3. 结合上下文的通用词匹配
    if (URL_WORD_RE.test(fieldText) && (hasApiContext || (isInput && (el.getAttribute('type') || '').toLowerCase() === 'url'))) {
        return FIELD_ROLES.URL;
    }
    if (KEY_WORD_RE.test(fieldText) && hasApiContext) {
        return FIELD_ROLES.KEY;
    }
    if (MODEL_WORD_RE.test(fieldText) && (hasApiContext || MODEL_WORD_RE.test(directText) || MODEL_WORD_RE.test(labelText))) {
        return FIELD_ROLES.MODEL;
    }

    return null;
}

/**
 * 兼容原生 JS / jQuery / Vue v-model / React 受控组件的赋值与事件派发
 */
function setNativeFieldValue(el, value) {
    if (!el || value === undefined || value === null) return false;
    const strVal = String(value);

    if (el.tagName === 'SELECT') {
        const options = Array.from(el.options || []);
        let matched = options.find(opt => opt.value === strVal);
        if (!matched) {
            matched = options.find(opt => opt.value.toLowerCase() === strVal.toLowerCase());
        }
        if (matched) {
            el.value = matched.value;
        } else {
            const injected = document.createElement('option');
            injected.value = strVal;
            injected.textContent = strVal;
            el.appendChild(injected);
            el.value = strVal;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    const proto = el instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;

    if (nativeSetter) {
        nativeSetter.call(el, strVal);
    } else {
        el.value = strVal;
    }

    // 兼容 React 内部 _valueTracker，确保受控输入框触发 onChange
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
        el._valueTracker.setValue('');
    }

    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}

/**
 * 查找当前输入框所属的最小插件/弹窗 API 配置分组容器，用于整套联动查找相邻的 URL / Key / Model 框
 */
function findSiblingApiFields(anchorEl, anchorRole) {
    const result = {
        [FIELD_ROLES.URL]: null,
        [FIELD_ROLES.KEY]: null,
        [FIELD_ROLES.MODEL]: null,
    };
    if (anchorRole) {
        result[anchorRole] = anchorEl;
    }

    const boundarySelector = '#extensions_settings, #extensions_settings2, #right-nav-panel, #left-nav-panel, body';
    let cur = anchorEl.parentElement;
    let bestCandidates = null;
    let depth = 0;

    while (cur && depth < 7) {
        if (cur.matches(boundarySelector)) break;

        const controls = Array.from(cur.querySelectorAll('input, textarea, select')).filter(
            node => isElementVisible(node) && !node.closest(EXCLUDED_CLOSEST_SELECTOR)
        );

        // 若容器内控件过多，说明已越界到包含多个无关模块的父级面板
        if (controls.length > 28) break;

        const roleBuckets = {
            [FIELD_ROLES.URL]: [],
            [FIELD_ROLES.KEY]: [],
            [FIELD_ROLES.MODEL]: [],
        };

        for (const ctrl of controls) {
            const r = ctrl === anchorEl
                ? anchorRole
                : detectFieldRole(ctrl, { allowSelect: true });
            if (r && roleBuckets[r]) {
                roleBuckets[r].push(ctrl);
            }
        }

        // 若单一角色出现超过 2 个输入框，说明已经跨进多组 API 面板，停止向上合并
        if (
            roleBuckets[FIELD_ROLES.URL].length > 2 ||
            roleBuckets[FIELD_ROLES.KEY].length > 2 ||
            roleBuckets[FIELD_ROLES.MODEL].length > 2
        ) {
            break;
        }

        const distinctRolesCount = Object.values(roleBuckets).filter(arr => arr.length > 0).length;
        if (distinctRolesCount >= 2) {
            bestCandidates = { controls, roleBuckets };
            // 已凑齐 URL + Key + Model 三件套时直接锁定该最小容器
            if (distinctRolesCount === 3) break;
        }

        // 遇到独立弹窗或抽屉内容边界时停止继续上探
        if (cur.matches('dialog, form, .inline-drawer-content, .popup-content')) {
            break;
        }

        cur = cur.parentElement;
        depth++;
    }

    if (!bestCandidates) return result;

    const { controls, roleBuckets } = bestCandidates;
    const anchorIdx = Math.max(0, controls.indexOf(anchorEl));

    for (const role of [FIELD_ROLES.URL, FIELD_ROLES.KEY, FIELD_ROLES.MODEL]) {
        if (result[role]) continue;
        const candidates = roleBuckets[role];
        if (!candidates || candidates.length === 0) continue;

        // 若同角色有 2 个候选（例如既有模型下拉框又有自定义模型输入框），优先选原生文本输入框且距离当前框最近的控件
        candidates.sort((a, b) => {
            const aIsText = a.tagName !== 'SELECT' ? 0 : 1;
            const bIsText = b.tagName !== 'SELECT' ? 0 : 1;
            if (aIsText !== bIsText) return aIsText - bIsText;
            const distA = Math.abs(controls.indexOf(a) - anchorIdx);
            const distB = Math.abs(controls.indexOf(b) - anchorIdx);
            return distA - distB;
        });

        result[role] = candidates[0];
    }

    return result;
}

/**
 * 修正 fixed 元素在含有 transform / backdrop-filter / top-layer dialog 容器内的坐标偏移
 */
function applyFixedPositionWithCompensation(el, desiredLeft, desiredTop) {
    el.style.left = `${Math.round(desiredLeft)}px`;
    el.style.top = `${Math.round(desiredTop)}px`;

    const actual = el.getBoundingClientRect();
    const dx = desiredLeft - actual.left;
    const dy = desiredTop - actual.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        el.style.left = `${Math.round(desiredLeft + dx)}px`;
        el.style.top = `${Math.round(desiredTop + dy)}px`;
    }
}

/**
 * 初始化全局悬浮小钥匙快速填写控制器
 */
export function initGlobalQuickFill({
    getConfigs,
    getSettings,
    onSettingsChange,
    resolveConfigSecret,
}) {
    let activeInput = null;
    let activeRole = null;
    let isPopoverOpen = false;
    let filterKeyword = '';
    let blurTimer = null;
    let rafId = null;

    // 创建全局唯一的小钥匙悬浮按钮与方案下拉面板
    const keyBtn = document.createElement('button');
    keyBtn.id = 'acm-quickfill-btn';
    keyBtn.type = 'button';
    keyBtn.title = '快速填入已保存的 API 方案';
    keyBtn.setAttribute('aria-label', '快速填入 API 方案');
    keyBtn.innerHTML = '<i class="fa-solid fa-key"></i>';
    keyBtn.style.display = 'none';

    const popover = document.createElement('div');
    popover.id = 'acm-quickfill-popover';
    popover.style.display = 'none';

    document.body.appendChild(keyBtn);
    document.body.appendChild(popover);

    function isEnabled() {
        const settings = getSettings();
        return settings?.quickFillEnabled !== false;
    }

    function isSingleOnly() {
        const settings = getSettings();
        return Boolean(settings?.quickFillSingleOnly);
    }

    function ensureHostContainer(targetEl) {
        // 若输入框位于原生 <dialog open> 顶层模态框内，需将浮动节点挂入该 dialog 才能显示在顶层之上
        const topDialog = targetEl?.closest?.('dialog[open]');
        const host = topDialog || document.body;
        if (keyBtn.parentElement !== host) {
            host.appendChild(keyBtn);
        }
        if (popover.parentElement !== host) {
            host.appendChild(popover);
        }
    }

    function extractConfigFillValues(config) {
        const source = normalizeSource(config?.source);
        const url = source === CHAT_COMPLETION_SOURCES.CUSTOM
            ? String((typeof config?.customUrl === 'string' ? config.customUrl : config?.url) || '').trim()
            : String(config?.reverseProxy || '').trim();
        const key = String(config?.key || '').trim();
        const model = String(config?.model || '').trim();
        return { source, url, key, model };
    }

    function hasBoundSecret(config) {
        const source = normalizeSource(config?.source);
        const secretIds = config?.secretIds && typeof config.secretIds === 'object' ? config.secretIds : null;
        if (secretIds && Object.values(secretIds).some(Boolean)) return true;
        return Boolean(source === CHAT_COMPLETION_SOURCES.CUSTOM && config?.secretId);
    }

    function positionFloatingElements() {
        if (!activeInput || !isEnabled() || !isElementVisible(activeInput)) {
            hideAll();
            return;
        }

        ensureHostContainer(activeInput);

        const rect = activeInput.getBoundingClientRect();
        const vw = window.innerWidth || document.documentElement.clientWidth;
        const vh = window.innerHeight || document.documentElement.clientHeight;

        // 视口外不可见时暂隐
        if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
            keyBtn.style.display = 'none';
            if (isPopoverOpen) closePopover();
            return;
        }

        keyBtn.style.display = 'inline-flex';
        const btnSize = 24;
        const insetRight = rect.width >= 110 ? 6 : 2;
        const btnLeft = Math.min(vw - btnSize - 4, Math.max(4, rect.right - btnSize - insetRight));
        const btnTop = rect.top + (rect.height - btnSize) / 2;
        applyFixedPositionWithCompensation(keyBtn, btnLeft, btnTop);

        if (isPopoverOpen) {
            popover.style.display = 'flex';
            const popWidth = Math.min(300, vw - 16);
            popover.style.width = `${popWidth}px`;

            const popRect = popover.getBoundingClientRect();
            const popHeight = popRect.height || 220;

            let popLeft = rect.right - popWidth;
            if (popLeft < 8) popLeft = Math.max(8, rect.left);
            if (popLeft + popWidth > vw - 8) popLeft = vw - popWidth - 8;

            const spaceBelow = vh - rect.bottom - 8;
            const spaceAbove = rect.top - 8;
            let popTop = rect.bottom + 5;
            if (spaceBelow < Math.min(popHeight, 190) && spaceAbove > spaceBelow) {
                popTop = Math.max(8, rect.top - popHeight - 5);
            }

            applyFixedPositionWithCompensation(popover, popLeft, popTop);
        }
    }

    function scheduleReposition() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
            rafId = null;
            positionFloatingElements();
        });
    }

    function renderPopoverContent() {
        const configs = Array.isArray(getConfigs()) ? getConfigs() : [];
        const singleOnly = isSingleOnly();
        const roleLabel = ROLE_LABELS[activeRole] || '当前框';
        const kw = filterKeyword.trim().toLowerCase();

        const filtered = configs
            .map((config, index) => ({ config, index }))
            .filter(({ config }) => {
                if (!kw) return true;
                const hay = `${config.name || ''} ${config.group || ''} ${config.model || ''} ${config.url || ''} ${config.customUrl || ''}`.toLowerCase();
                return hay.includes(kw);
            });

        const grouped = {};
        for (const item of filtered) {
            const g = item.config.group || '未分组';
            if (!grouped[g]) grouped[g] = [];
            grouped[g].push(item);
        }

        let listHtml = '';
        if (configs.length === 0) {
            listHtml = '<div class="acm-qf-empty">暂无已保存的 API 方案</div>';
        } else if (filtered.length === 0) {
            listHtml = '<div class="acm-qf-empty">无匹配方案</div>';
        } else {
            Object.keys(grouped).sort().forEach(groupName => {
                const items = grouped[groupName];
                listHtml += `<div class="acm-qf-group-title">${escapeHtml(groupName)} <span>(${items.length})</span></div>`;
                items.forEach(({ config, index }) => {
                    const { source, url, key, model } = extractConfigFillValues(config);
                    const sourceClass = source !== CHAT_COMPLETION_SOURCES.CUSTOM
                        ? ` acm-qf-item-${source}`
                        : '';
                    const hasKey = Boolean(key) || hasBoundSecret(config);

                    const badges = [
                        url ? '<span class="acm-qf-cap">URL</span>' : '',
                        hasKey ? '<span class="acm-qf-cap">Key</span>' : '',
                        model ? '<span class="acm-qf-cap">模型</span>' : '',
                    ].filter(Boolean).join('');

                    const subLine = model
                        ? escapeHtml(model)
                        : (url ? escapeHtml(url.replace(/^https?:\/\//i, '')) : '未设置模型');

                    listHtml += `
                        <button type="button" class="acm-qf-item${sourceClass}" data-index="${index}">
                            <div class="acm-qf-item-top">
                                <span class="acm-qf-item-name" title="${escapeHtml(config.name)}">${escapeHtml(config.name)}</span>
                                <span class="acm-qf-item-caps">${badges}</span>
                            </div>
                            <div class="acm-qf-item-sub" title="${subLine}">${subLine}</div>
                        </button>
                    `;
                });
            });
        }

        const showSearch = configs.length >= 4 || Boolean(filterKeyword);

        popover.innerHTML = `
            <div class="acm-qf-header">
                <span class="acm-qf-title"><i class="fa-solid fa-key"></i> 快速填入</span>
                <button type="button" class="acm-qf-mode-btn ${singleOnly ? 'is-single' : 'is-linked'}" title="切换：整套联动填入相邻 URL/密钥/模型，或仅填当前${escapeHtml(roleLabel)}框">
                    ${singleOnly ? `仅填${escapeHtml(roleLabel)}` : '整套联动'}
                </button>
            </div>
            ${showSearch ? `
                <div class="acm-qf-search-wrap">
                    <input type="text" class="acm-qf-search" placeholder="筛选方案或模型..." value="${escapeHtml(filterKeyword)}">
                </div>
            ` : ''}
            <div class="acm-qf-list">${listHtml}</div>
        `;
    }

    function openPopover() {
        if (!activeInput) return;
        filterKeyword = '';
        isPopoverOpen = true;
        keyBtn.classList.add('is-open');
        renderPopoverContent();
        popover.style.display = 'flex';
        positionFloatingElements();
    }

    function closePopover() {
        isPopoverOpen = false;
        filterKeyword = '';
        keyBtn.classList.remove('is-open');
        popover.style.display = 'none';
    }

    function hideAll() {
        closePopover();
        keyBtn.style.display = 'none';
        activeInput = null;
        activeRole = null;
    }

    async function applyQuickFillConfig(config) {
        if (!config || !activeInput || !activeInput.isConnected) {
            hideAll();
            return;
        }

        const targetEl = activeInput;
        const targetRole = activeRole || detectFieldRole(targetEl) || FIELD_ROLES.URL;
        const singleOnly = isSingleOnly();

        let { url, key, model } = extractConfigFillValues(config);
        let secretBlocked = false;

        // 若没有明文 key 但绑定了酒馆 secretId，尝试动态读取明文
        if (!key && hasBoundSecret(config) && typeof resolveConfigSecret === 'function') {
            try {
                const resolved = await resolveConfigSecret(config);
                if (resolved) {
                    key = resolved;
                } else {
                    secretBlocked = true;
                }
            } catch {
                secretBlocked = true;
            }
        }

        const valuesByRole = {
            [FIELD_ROLES.URL]: url,
            [FIELD_ROLES.KEY]: key,
            [FIELD_ROLES.MODEL]: model,
        };

        const filledLabels = [];

        if (singleOnly) {
            const val = valuesByRole[targetRole];
            if (!val) {
                if (targetRole === FIELD_ROLES.KEY && secretBlocked) {
                    toastr.warning('该方案的密钥受酒馆保护无法导出明文，请在方案中补填明文密钥后再跨插件填入', 'API配置管理器');
                } else {
                    toastr.warning(`方案「${config.name}」未设置${ROLE_LABELS[targetRole] || '该项'}，未覆盖当前输入框`, 'API配置管理器');
                }
                closePopover();
                return;
            }
            if (setNativeFieldValue(targetEl, val)) {
                filledLabels.push(ROLE_LABELS[targetRole]);
            }
        } else {
            const fields = findSiblingApiFields(targetEl, targetRole);
            for (const role of [FIELD_ROLES.URL, FIELD_ROLES.KEY, FIELD_ROLES.MODEL]) {
                const fieldEl = fields[role];
                const val = valuesByRole[role];
                if (fieldEl && val) {
                    if (setNativeFieldValue(fieldEl, val)) {
                        filledLabels.push(ROLE_LABELS[role]);
                    }
                }
            }

            // 兜底：若当前框角色对应的值为空且一个字段都没填上，给出明确提示
            if (filledLabels.length === 0) {
                if (secretBlocked) {
                    toastr.warning('该方案的密钥受酒馆保护无法读取明文，且无其他可填字段', 'API配置管理器');
                } else {
                    toastr.warning(`方案「${config.name}」暂无可填入当前区域的匹配字段`, 'API配置管理器');
                }
                closePopover();
                return;
            }
        }

        closePopover();

        if (secretBlocked && !filledLabels.includes(ROLE_LABELS[FIELD_ROLES.KEY])) {
            toastr.info(`已填入「${config.name}」(${filledLabels.join(' + ')})；密钥受酒馆保护未导出明文`, 'API配置管理器');
        } else {
            toastr.success(`已填入「${config.name}」(${filledLabels.join(' + ')})`, 'API配置管理器');
        }
    }

    function activateForInput(el) {
        if (!isEnabled()) return;
        const role = detectFieldRole(el, { allowSelect: false });
        if (!role || !isElementVisible(el)) return;

        if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
        }

        const changedInput = activeInput !== el;
        activeInput = el;
        activeRole = role;

        if (changedInput && isPopoverOpen) {
            closePopover();
        }

        positionFloatingElements();
    }

    // 聚焦或点击合格的 API 输入框时浮现小钥匙（方案 1A）
    document.addEventListener('focusin', (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.closest('#acm-quickfill-popover, #acm-quickfill-btn')) return;

        const role = detectFieldRole(target, { allowSelect: false });
        if (role) {
            activateForInput(target);
        } else if (!isPopoverOpen) {
            hideAll();
        }
    }, true);

    document.addEventListener('click', (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.closest('#acm-quickfill-popover, #acm-quickfill-btn')) return;

        if (document.activeElement === target) {
            const role = detectFieldRole(target, { allowSelect: false });
            if (role) {
                activateForInput(target);
            }
        }
    }, true);

    document.addEventListener('focusout', () => {
        if (blurTimer) clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
            const focused = document.activeElement;
            if (focused && (focused === activeInput || focused.closest?.('#acm-quickfill-popover, #acm-quickfill-btn'))) {
                return;
            }
            if (!isPopoverOpen) {
                hideAll();
            }
        }, 160);
    }, true);

    // 点击空白处关闭下拉与小钥匙
    document.addEventListener('pointerdown', (e) => {
        if (!activeInput && !isPopoverOpen) return;
        const target = e.target;
        if (!(target instanceof Node)) return;

        if (keyBtn.contains(target) || popover.contains(target) || activeInput?.contains(target)) {
            return;
        }
        hideAll();
    }, true);

    // 按 ESC 关闭下拉面板
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isPopoverOpen) {
            e.stopPropagation();
            closePopover();
        }
    }, true);

    // 页面或内部抽屉滚动、窗口缩放时实时跟随定位
    window.addEventListener('scroll', () => {
        if (activeInput) scheduleReposition();
    }, true);

    window.addEventListener('resize', () => {
        if (activeInput) scheduleReposition();
    });

    // 小钥匙按钮交互：阻止默认 mousedown 以免原输入框失焦导致移动端键盘闪烁
    keyBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
    });

    keyBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!activeInput) return;
        if (isPopoverOpen) {
            closePopover();
        } else {
            openPopover();
        }
    });

    // 下拉面板内部事件委托
    popover.addEventListener('pointerdown', (e) => {
        const target = e.target;
        if (target instanceof HTMLElement && !target.classList.contains('acm-qf-search')) {
            // 点击按钮时不抢走焦点，搜索框允许正常聚焦输入
            e.preventDefault();
        }
        e.stopPropagation();
    });

    popover.addEventListener('input', (e) => {
        const target = e.target;
        if (target instanceof HTMLInputElement && target.classList.contains('acm-qf-search')) {
            filterKeyword = target.value;
            const cursorPos = target.selectionStart ?? filterKeyword.length;
            renderPopoverContent();
            const newSearch = popover.querySelector('.acm-qf-search');
            if (newSearch instanceof HTMLInputElement) {
                newSearch.focus();
                newSearch.setSelectionRange(cursorPos, cursorPos);
            }
            scheduleReposition();
        }
    });

    popover.addEventListener('click', async (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;

        // 切换“整套联动 / 仅填当前框”
        const modeBtn = target.closest('.acm-qf-mode-btn');
        if (modeBtn) {
            e.preventDefault();
            e.stopPropagation();
            const settings = getSettings();
            if (settings) {
                settings.quickFillSingleOnly = !settings.quickFillSingleOnly;
                if (typeof onSettingsChange === 'function') onSettingsChange();
            }
            renderPopoverContent();
            scheduleReposition();
            return;
        }

        // 选择具体方案并填入
        const itemBtn = target.closest('.acm-qf-item');
        if (itemBtn) {
            e.preventDefault();
            e.stopPropagation();
            const idx = Number(itemBtn.getAttribute('data-index'));
            const configs = getConfigs();
            if (Array.isArray(configs) && configs[idx]) {
                await applyQuickFillConfig(configs[idx]);
            }
        }
    });

    return {
        refresh() {
            if (isPopoverOpen) {
                renderPopoverContent();
                scheduleReposition();
            }
        },
        setEnabled(enabled) {
            if (!enabled) {
                hideAll();
            }
        },
    };
}
