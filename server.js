const express = require('express');
const axios = require('axios');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.static('public'));

const API_BASE = 'https://www.appleemail.top';
const ACCOUNTS_FILE = path.join(__dirname, 'accounts.txt');

// 缓存 access_token：key 为 client_id，value 为 { token, expiresAt }
const tokenCache = new Map();

/**
 * 读取并解析 accounts.txt
 * @returns {Array<{email: string, clientId: string, refreshToken: string}>}
 */
function loadAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) {
        console.error('accounts.txt 文件不存在');
        return [];
    }
    const content = fs.readFileSync(ACCOUNTS_FILE, 'utf-8').trim();
    if (!content) return [];
    const lines = content.split('\n').filter(line => line.trim() !== '');
    const accounts = [];
    for (const line of lines) {
        const parts = line.trim().split(/\s+/); // 用空格或tab分割
        if (parts.length >= 3) {
            accounts.push({
                email: parts[0],
                clientId: parts[1],
                refreshToken: parts[2]
            });
        }
    }
    return accounts;
}

/**
 * 根据 client_id 和 refresh_token 获取 access_token（带缓存）
 */
async function getAccessToken(clientId, refreshToken) {
    const cached = tokenCache.get(clientId);
    if (cached && Date.now() < cached.expiresAt) {
        return cached.token;
    }

    try {
        const res = await axios.post(`${API_BASE}/api/auth`, {
            client_id: clientId,
            refresh_token: refreshToken,
            grant_type: 'refresh_token'
        });
        const accessToken = res.data.access_token;
        const expiresIn = res.data.expires_in || 3600;
        tokenCache.set(clientId, {
            token: accessToken,
            expiresAt: Date.now() + (expiresIn - 60) * 1000 // 提前1分钟过期
        });
        return accessToken;
    } catch (err) {
        console.error(`获取 access_token 失败 (client_id: ${clientId}):`, err.response?.data || err.message);
        throw new Error('授权失败，请检查账号凭证是否有效');
    }
}

/**
 * 获取指定邮箱的最新验证码
 */
app.get('/api/get-code', async (req, res) => {
    const email = (req.query.email || '').trim().toLowerCase();
    if (!email) {
        return res.status(400).json({ success: false, message: '请输入邮箱地址' });
    }

    // 1. 查找账号
    const accounts = loadAccounts();
    const account = accounts.find(acc => acc.email.toLowerCase() === email);
    if (!account) {
        return res.json({ success: false, message: '该邮箱未授权，请联系管理员添加账号' });
    }

    // 2. 获取 access_token
    let token;
    try {
        token = await getAccessToken(account.clientId, account.refreshToken);
    } catch (e) {
        return res.status(500).json({ success: false, message: e.message });
    }

    // 3. 获取邮件列表
    try {
        const mailRes = await axios.get(`${API_BASE}/api/mail-all`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const mails = mailRes.data?.data;
        if (!mails || mails.length === 0) {
            return res.json({ success: false, message: '收件箱为空，没有新邮件' });
        }

        // 取最新的一封
        const latest = mails[0];
        if (latest.verificationCode) {
            return res.json({
                success: true,
                code: latest.verificationCode,
                from: latest.from,
                subject: latest.subject
            });
        } else {
            return res.json({ success: false, message: '最新邮件中未检测到验证码，请稍后再试' });
        }
    } catch (err) {
        console.error('获取邮件失败:', err.response?.data || err.message);
        return res.status(502).json({ success: false, message: '邮件服务暂时不可用，请稍后重试' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`✅ 服务已启动：http://localhost:${PORT}`);
    console.log(`📁 账号文件：${ACCOUNTS_FILE}`);
});
