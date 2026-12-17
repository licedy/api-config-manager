// 来源定义、Vertex AI 字段读写与“从当前酒馆界面拉取配置”逻辑

export const CHAT_COMPLETION_SOURCES = {
    CUSTOM: 'custom',
    MAKERSUITE: 'makersuite',
    VERTEXAI: 'vertexai',
};

export const VERTEXAI_AUTH_MODES = {
    EXPRESS: 'express',
    FULL: 'full',
};

export const VERTEXAI_COMMON_REGIONS = [
    'global',
    'us-central1',
    'us-east4',
    'us-west1',
    'europe-west1',
    'europe-west4',
    'asia-northeast1',
    'asia-southeast1',
];

export const SUPPORTED_SOURCES = [
    CHAT_COMPLETION_SOURCES.CUSTOM,
    CHAT_COMPLETION_SOURCES.MAKERSUITE,
    CHAT_COMPLETION_SOURCES.VERTEXAI,
];

export const SOURCE_LABELS = {
    [CHAT_COMPLETION_SOURCES.CUSTOM]: 'Custom (OpenAI兼容)',
    [CHAT_COMPLETION_SOURCES.MAKERSUITE]: 'Google AI Studio',
    [CHAT_COMPLETION_SOURCES.VERTEXAI]: 'Google Vertex AI',
};

export const SOURCE_MODEL_SELECTORS = {
    [CHAT_COMPLETION_SOURCES.CUSTOM]: '#model_custom_select',
    [CHAT_COMPLETION_SOURCES.MAKERSUITE]: '#model_google_select',
    [CHAT_COMPLETION_SOURCES.VERTEXAI]: '#model_vertexai_select',
};

export const SOURCE_MODEL_SETTING_KEYS = {
    [CHAT_COMPLETION_SOURCES.CUSTOM]: 'custom_model',
    [CHAT_COMPLETION_SOURCES.MAKERSUITE]: 'google_model',
    [CHAT_COMPLETION_SOURCES.VERTEXAI]: 'vertexai_model',
};

export function normalizeSource(source) {
    if (source === CHAT_COMPLETION_SOURCES.MAKERSUITE) return CHAT_COMPLETION_SOURCES.MAKERSUITE;
    if (source === CHAT_COMPLETION_SOURCES.VERTEXAI) return CHAT_COMPLETION_SOURCES.VERTEXAI;
    return CHAT_COMPLETION_SOURCES.CUSTOM;
}

export function normalizeVertexAuthMode(mode) {
    return mode === VERTEXAI_AUTH_MODES.FULL
        ? VERTEXAI_AUTH_MODES.FULL
        : VERTEXAI_AUTH_MODES.EXPRESS;
}

export function getSourceSecretKey(source, SECRET_KEYS, vertexaiAuthMode = VERTEXAI_AUTH_MODES.EXPRESS) {
    const normalized = normalizeSource(source);
    if (normalized === CHAT_COMPLETION_SOURCES.CUSTOM) {
        return SECRET_KEYS?.CUSTOM || 'api_key_custom';
    }
    if (normalized === CHAT_COMPLETION_SOURCES.MAKERSUITE) {
        return SECRET_KEYS?.MAKERSUITE || 'api_key_makersuite';
    }
    if (normalized === CHAT_COMPLETION_SOURCES.VERTEXAI) {
        if (normalizeVertexAuthMode(vertexaiAuthMode) === VERTEXAI_AUTH_MODES.FULL) {
            return SECRET_KEYS?.VERTEXAI_SERVICE_ACCOUNT || 'vertexai_service_account_json';
        }
        return SECRET_KEYS?.VERTEXAI || 'api_key_vertexai';
    }
    return SECRET_KEYS?.CUSTOM || 'api_key_custom';
}

export function applyVertexAiFields(config, oai_settings) {
    const authMode = normalizeVertexAuthMode(config?.vertexaiAuthMode);

    const $authSelect = $('#vertexai_auth_mode');
    if ($authSelect.length) {
        $authSelect.val(authMode).trigger('change');
    }
    const $authRadio = $(`input[name="vertexai_auth_mode"][value="${authMode}"]`);
    if ($authRadio.length) {
        $authRadio.prop('checked', true).trigger('change');
    }
    if (typeof oai_settings !== 'undefined') {
        oai_settings.vertexai_auth_mode = authMode;
    }

    if (config?.vertexaiRegion !== undefined) {
        const region = config.vertexaiRegion ?? '';
        const $region = $('#vertexai_region');
        if ($region.length) {
            if ($region.is('select') && region && !$region.find(`option[value="${region}"]`).length) {
                $region.append(`<option value="${region}">${region}</option>`);
            }
            $region.val(region).trigger('change').trigger('input');
        }
        if (typeof oai_settings !== 'undefined') {
            oai_settings.vertexai_region = region;
        }
    }

    if (authMode === VERTEXAI_AUTH_MODES.EXPRESS && config?.vertexaiExpressProjectId !== undefined) {
        const projectId = config.vertexaiExpressProjectId ?? '';
        $('#vertexai_express_project_id').val(projectId).trigger('input');
        if (typeof oai_settings !== 'undefined') {
            oai_settings.vertexai_express_project_id = projectId;
        }
    }
}

function readCurrentVertexAuthMode(oai_settings) {
    const selectVal = $('#vertexai_auth_mode').val();
    if (typeof selectVal === 'string' && selectVal) {
        return normalizeVertexAuthMode(selectVal);
    }
    const radioVal = $('input[name="vertexai_auth_mode"]:checked').val();
    if (typeof radioVal === 'string' && radioVal) {
        return normalizeVertexAuthMode(radioVal);
    }
    return normalizeVertexAuthMode(oai_settings?.vertexai_auth_mode);
}

function readCurrentRawKeyInput(source, vertexaiAuthMode) {
    if (source === CHAT_COMPLETION_SOURCES.CUSTOM) {
        return String($('#api_key_custom').val() || '').trim();
    }
    if (source === CHAT_COMPLETION_SOURCES.MAKERSUITE) {
        return String($('#api_key_makersuite').val() || '').trim();
    }
    if (source === CHAT_COMPLETION_SOURCES.VERTEXAI) {
        if (normalizeVertexAuthMode(vertexaiAuthMode) === VERTEXAI_AUTH_MODES.FULL) {
            return String($('#vertexai_service_account_json').val() || '').trim();
        }
        return String($('#api_key_vertexai').val() || '').trim();
    }
    return '';
}

function buildSuggestedName({ source, model, customUrl, vertexaiRegion }) {
    if (model) return model;
    if (source === CHAT_COMPLETION_SOURCES.CUSTOM && customUrl) {
        try {
            const host = new URL(customUrl).host;
            if (host) return `Custom (${host})`;
        } catch {
            // 忽略非法 URL
        }
    }
    if (source === CHAT_COMPLETION_SOURCES.VERTEXAI && vertexaiRegion) {
        return `Vertex AI (${vertexaiRegion})`;
    }
    return SOURCE_LABELS[source] || 'API配置';
}

/**
 * 从当前酒馆 API 连接界面及 secrets 状态拉取生效配置
 */
export async function pullCurrentTavernConfig({
    secret_state,
    readSecretState,
    findSecret,
    oai_settings,
    SECRET_KEYS,
}) {
    const rawSource = String(
        $('#chat_completion_source').val() ||
        oai_settings?.chat_completion_source ||
        ''
    ).trim();

    if (!SUPPORTED_SOURCES.includes(rawSource)) {
        return {
            supported: false,
            rawSource,
        };
    }

    const source = normalizeSource(rawSource);
    const vertexaiAuthMode = source === CHAT_COMPLETION_SOURCES.VERTEXAI
        ? readCurrentVertexAuthMode(oai_settings)
        : undefined;

    const customUrl = source === CHAT_COMPLETION_SOURCES.CUSTOM
        ? String($('#custom_api_url_text').val() || oai_settings?.custom_url || '').trim()
        : '';

    const reverseProxy = (source === CHAT_COMPLETION_SOURCES.MAKERSUITE || source === CHAT_COMPLETION_SOURCES.VERTEXAI)
        ? String($('#openai_reverse_proxy').val() || oai_settings?.reverse_proxy || '').trim()
        : '';

    const proxyPassword = (source === CHAT_COMPLETION_SOURCES.MAKERSUITE || source === CHAT_COMPLETION_SOURCES.VERTEXAI)
        ? String($('#openai_proxy_password').val() || oai_settings?.proxy_password || '').trim()
        : '';

    const vertexaiRegion = source === CHAT_COMPLETION_SOURCES.VERTEXAI
        ? String($('#vertexai_region').val() || oai_settings?.vertexai_region || '').trim()
        : '';

    const vertexaiExpressProjectId = source === CHAT_COMPLETION_SOURCES.VERTEXAI
        ? String($('#vertexai_express_project_id').val() || oai_settings?.vertexai_express_project_id || '').trim()
        : '';

    let model = '';
    if (source === CHAT_COMPLETION_SOURCES.CUSTOM) {
        model = String(
            $('#custom_model_id').val() ||
            $('#model_custom_select').val() ||
            oai_settings?.custom_model ||
            ''
        ).trim();
    } else if (source === CHAT_COMPLETION_SOURCES.MAKERSUITE) {
        model = String(
            $('#model_google_select').val() ||
            oai_settings?.google_model ||
            ''
        ).trim();
    } else if (source === CHAT_COMPLETION_SOURCES.VERTEXAI) {
        model = String(
            $('#model_vertexai_select').val() ||
            oai_settings?.vertexai_model ||
            ''
        ).trim();
    }

    // 读取当前激活密钥：优先取输入框未保存明文，否则查 secrets 系统（可读明文直接回填，否则绑定 active secretId）
    const secretKey = getSourceSecretKey(source, SECRET_KEYS, vertexaiAuthMode);
    let key = readCurrentRawKeyInput(source, vertexaiAuthMode);
    let boundSecret = null;

    if (!key && secretKey) {
        try {
            await readSecretState();
        } catch (err) {
            console.warn('读取酒馆密钥状态失败:', err);
        }

        const secrets = Array.isArray(secret_state?.[secretKey]) ? secret_state[secretKey] : [];
        const activeSecret = secrets.find(s => s?.active) || secrets[secrets.length - 1] || null;

        if (activeSecret?.id) {
            boundSecret = {
                secretKey,
                id: activeSecret.id,
                label: activeSecret.label || '',
            };

            try {
                const realValue = await findSecret(secretKey, activeSecret.id);
                if (typeof realValue === 'string' && realValue.trim()) {
                    key = realValue.trim();
                }
            } catch (err) {
                console.warn('读取明文密钥不可用，将改用密钥ID绑定:', err);
            }
        }
    }

    return {
        supported: true,
        source,
        customUrl,
        reverseProxy,
        proxyPassword,
        vertexaiAuthMode,
        vertexaiRegion,
        vertexaiExpressProjectId,
        model,
        key,
        boundSecret,
        suggestedName: buildSuggestedName({ source, model, customUrl, vertexaiRegion }),
    };
}
