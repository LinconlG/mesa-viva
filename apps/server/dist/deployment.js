// Opt-in deployment profiles; npm start on the development PC is unchanged.
export function validateServerDeployment() {
    const profile = process.env.DEPLOYMENT_PROFILE;
    if (profile !== 'server' && profile !== 'lan')
        return;
    if (profile === 'lan') {
        const ip = process.env.LAN_IP ?? '';
        const privateIP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) && ip.split('.').length === 4 && ip.split('.').every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
        if (!privateIP || process.env.LIVEKIT_URL !== `wss://${ip}:8444` || process.env.LIVEKIT_INTERNAL_URL !== 'http://127.0.0.1:17880' || process.env.PORT !== '3100')
            throw new Error('O perfil LAN exige IPv4 privado, voz WSS e as portas internas do Compose LAN.');
    }
    else {
        const domain = (value) => Boolean(value && value.length <= 253 && value.includes('.') && value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) && !/\.example$|\.invalid$|(^|\.)example\.(com|net|org)$|^\d+(\.\d+){3}$/i.test(value));
        if (!domain(process.env.RPG_DOMAIN) || !domain(process.env.VOICE_DOMAIN) || process.env.RPG_DOMAIN?.toLowerCase() === process.env.VOICE_DOMAIN?.toLowerCase())
            throw new Error('Configure dois domínios públicos distintos em RPG_DOMAIN e VOICE_DOMAIN.');
        if (process.env.LIVEKIT_URL !== `wss://${process.env.VOICE_DOMAIN}` || process.env.LIVEKIT_INTERNAL_URL !== 'http://127.0.0.1:7880')
            throw new Error('URLs do LiveKit incompatíveis com o perfil de servidor.');
    }
    const key = process.env.LIVEKIT_API_KEY ?? '';
    const secret = process.env.LIVEKIT_API_SECRET ?? '';
    if (!/^[a-z0-9_-]{12,128}$/i.test(key) || secret.length < 32 || /SUBSTITUA|CHANGE_ME|EXAMPLE/i.test(key + secret) || key === secret)
        throw new Error('Configure credenciais novas do LiveKit; exemplos de desenvolvimento não são aceitos nos perfis LAN/servidor.');
    if (process.env.COOKIE_SECURE !== 'true' || process.env.HOST !== '127.0.0.1' || process.env.TRUST_PROXY_LOOPBACK !== 'true')
        throw new Error('O perfil de implantação exige cookies seguros, bind local e proxy local confiável.');
}
