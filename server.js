const express = require('express');
const axios = require('axios');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.static('public'));
app.use(express.json());

const API_BASE = 'https://www.appleemail.top';
let cachedToken = null;
let tokenExpiry = 0;

// 获取 access_token（自动缓存）
async function getAccessToken() {
    if (cachedToken && Date.now() < tokenExpiry) {
        return cachedToken;
    }
    try {
        const res = await axios.post(`${API_BASE}/api/auth`, {
            client_id: process.env.CLIENT_ID,
            refresh_token: process.env.REFRESH_TOKEN,
            grant_type: 'refresh_token'
        });
        cachedToken = res.data.access_token;
        tokenExpiry = Date.now() + (res.data.expires_in - 60) * 1000; // 提前60秒过期
        console.log('新token获取成功');
        return cachedToken;
    } catch (err) {
        console.error('获取access_token失败:', err.response?.data || err.message);
        throw new Error('身份验证失败，请检查CLIENT_ID和REFRESH_TOKEN');
    }
}

// 获取最新邮件中的验证码
app.get('/api/get-code', async (req, res) => {
    try {
        const token = await getAccessToken();
        const mailRes = await axios.get(`${API_BASE}/api/mail-all`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        
        // API返回的结构示例：{ code:200, data: [{ ..., verificationCode:'123456' }] }
        const mails = mailRes.data?.data;
        if (!mails || mails.length === 0) {
            return res.json({ success: false, message: '收件箱为空，暂无验证码' });
        }
        const latest = mails[0];
        if (latest.verificationCode) {
            return res.json({ success: true, code: latest.verificationCode, from: latest.from });
        } else {
            return res.json({ success: false, message: '最新邮件未检测到验证码' });
        }
    } catch (err) {
        console.error('获取邮件失败:', err.response?.data || err.message);
        res.status(500).json({ success: false, message: '服务器错误，请稍后再试' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`服务已启动，端口 ${PORT}`));
