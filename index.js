import axios from 'axios';
import cfonts from 'cfonts';
import gradient from 'gradient-string';
import chalk from 'chalk';
import fs from 'fs/promises';
import readline from 'readline';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import ora from 'ora';
import { ethers } from 'ethers';

const logger = {
  info: (msg, options = {}) => {
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const emoji = options.emoji || 'ℹ️  ';
    const context = options.context ? `[${options.context}] ` : '';
    const level = chalk.green('INFO');
    const formattedMsg = `[ ${chalk.gray(timestamp)} ] ${emoji}${level} ${chalk.white(context.padEnd(20))}${chalk.white(msg)}`;
    console.log(formattedMsg);
  },
  warn: (msg, options = {}) => {
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const emoji = options.emoji || '⚠️ ';
    const context = options.context ? `[${options.context}] ` : '';
    const level = chalk.yellow('WARN');
    const formattedMsg = `[ ${chalk.gray(timestamp)} ] ${emoji}${level} ${chalk.white(context.padEnd(20))}${chalk.white(msg)}`;
    console.log(formattedMsg);
  },
  error: (msg, options = {}) => {
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const emoji = options.emoji || '❌ ';
    const context = options.context ? `[${options.context}] ` : '';
    const level = chalk.red('ERROR');
    const formattedMsg = `[ ${chalk.gray(timestamp)} ] ${emoji}${level} ${chalk.white(context.padEnd(20))}${chalk.white(msg)}`;
    console.log(formattedMsg);
  },
  debug: (msg, options = {}) => {
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const emoji = options.emoji || '🔍  ';
    const context = options.context ? `[${options.context}] ` : '';
    const level = chalk.blue('DEBUG');
    const formattedMsg = `[ ${chalk.gray(timestamp)} ] ${emoji}${level} ${chalk.white(context.padEnd(20))}${chalk.white(msg)}`;
    console.log(formattedMsg);
  }
};

function delay(seconds) {
  return new Promise(resolve => setTimeout(resolve, seconds * 1000));
}

async function countdown(seconds, message) {
  return new Promise((resolve) => {
    let remaining = seconds;
    process.stdout.write(`${message} ${remaining}s remaining...`);
    const interval = setInterval(() => {
      remaining--;
      process.stdout.clearLine();
      process.stdout.cursorTo(0);
      process.stdout.write(`${message} ${remaining}s remaining...`);
      if (remaining <= 0) {
        clearInterval(interval);
        process.stdout.clearLine();
        process.stdout.cursorTo(0);
        resolve();
      }
    }, 1000);
  });
}

function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*m/g, '');
}

function centerText(text, width) {
  const cleanText = stripAnsi(text);
  const textLength = cleanText.length;
  const totalPadding = Math.max(0, width - textLength);
  const leftPadding = Math.floor(totalPadding / 2);
  const rightPadding = totalPadding - leftPadding;
  return `${' '.repeat(leftPadding)}${text}${' '.repeat(rightPadding)}`;
}

function printHeader(title) {
  const width = 80;
  console.log(gradient.morning(`┬${'─'.repeat(width - 2)}┬`));
  console.log(gradient.morning(`│ ${title.padEnd(width - 4)} │`));
  console.log(gradient.morning(`┴${'─'.repeat(width - 2)}┴`));
}

function printInfo(label, value, context) {
  logger.info(`${label.padEnd(15)}: ${chalk.cyan(value)}`, { emoji: '📍 ', context });
}

function printProfileInfo(address, points, context) {
  printHeader(`Profile Info ${context}`);
  printInfo('Wallet Address', maskAddress(address), context);
  printInfo('Total Points', points.toString(), context);
  console.log('\n');
}

const userAgents = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/102.0'
];

function getRandomUserAgent() {
  return userAgents[Math.floor(Math.random() * userAgents.length)];
}

function getAxiosConfig(proxy, additionalHeaders = {}, cookies = []) {
  const headers = {
    'accept': 'application/json, text/plain, */*',
    'accept-encoding': 'gzip, deflate, br, zstd',
    'accept-language': 'en-US,en;q=0.9,id;q=0.8',
    'cache-control': 'no-cache',
    'content-type': 'application/json',
    'origin': 'https://mission.superintent.ai',
    'pragma': 'no-cache',
    'priority': 'u=1, i',
    'sec-ch-ua': '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-site',
    'user-agent': getRandomUserAgent(),
    ...additionalHeaders
  };
  if (cookies.length > 0) {
    headers['cookie'] = cookies.join('; ');
  }
  const config = {
    headers,
    timeout: 60000
  };
  if (proxy) {
    config.httpsAgent = newAgent(proxy);
    config.proxy = false;
  }
  return config;
}

function newAgent(proxy) {
  if (proxy.startsWith('http://') || proxy.startsWith('https://')) {
    return new HttpsProxyAgent(proxy);
  } else if (proxy.startsWith('socks4://') || proxy.startsWith('socks5://')) {
    return new SocksProxyAgent(proxy);
  } else {
    logger.warn(`Unsupported proxy: ${proxy}`);
    return null;
  }
}

async function requestWithRetry(method, url, payload = null, config = {}, retries = 3, backoff = 2000, context) {
  for (let i = 0; i < retries; i++) {
    try {
      let response;
      if (method.toLowerCase() === 'get') {
        response = await axios.get(url, config);
      } else if (method.toLowerCase() === 'post') {
        response = await axios.post(url, payload, config);
      } else {
        throw new Error(`Method ${method} not supported`);
      }
      return response;
    } catch (error) {
      let errorMsg = error.message;
      if (error.response) {
        errorMsg += ` | Status: ${error.response.status} | Body: ${JSON.stringify(error.response.data || 'No body')}`;
      }
      logger.error(`Request failed: ${errorMsg}`, { context });

      if (error.response && error.response.status === 429) {
        backoff = Math.max(backoff, 5000);
      }

      if (error.response && error.response.status >= 500 && i < retries - 1) {
        logger.warn(`Retrying ${method.toUpperCase()} ${url} (${i + 1}/${retries}) due to server error`, { emoji: '🔄', context });
        await delay(backoff / 1000);
        backoff *= 2; 
        continue;
      }
      if (i < retries - 1) {
        logger.warn(`Retrying ${method.toUpperCase()} ${url} (${i + 1}/${retries})`, { emoji: '🔄', context });
        await delay(backoff / 1000);
        backoff *= 1.5;
        continue;
      }
      throw error;
    }
  }
}

async function readAccounts() {
  try {
    const data = await fs.readFile('pk.txt', 'utf-8');
    const privateKeys = data.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    const accounts = privateKeys.map(pk => ({ privateKey: pk }));
    if (accounts.length === 0) {
      throw new Error('No private keys found in pk.txt');
    }
    logger.info(`Loaded ${accounts.length} account${accounts.length === 1 ? '' : 's'}`, { emoji: '🔑 ' });
    return accounts;
  } catch (error) {
    logger.error(`Failed to read pk.txt: ${error.message}`, { emoji: '❌ ' });
    return [];
  }
}

async function readProxies() {
  try {
    const data = await fs.readFile('proxy.txt', 'utf-8');
    const proxies = data.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    if (proxies.length === 0) {
      logger.warn('No proxies found. Proceeding without proxy.', { emoji: '⚠️ ' });
    } else {
      logger.info(`Loaded ${proxies.length} prox${proxies.length === 1 ? 'y' : 'ies'}`, { emoji: '🌐 ' });
    }
    return proxies;
  } catch (error) {
    logger.warn('proxy.txt not found.', { emoji: '⚠️ ' });
    return [];
  }
}

function maskAddress(address) {
  return address ? `${address.slice(0, 6)}${'*'.repeat(6)}${address.slice(-6)}` : 'N/A';
}

function deriveWalletAddress(privateKey) {
  try {
    const wallet = new ethers.Wallet(privateKey);
    return wallet.address;
  } catch (error) {
    logger.error(`Failed to derive address: ${error.message}`);
    return null;
  }
}

async function createSIWEMessageAndSign(privateKey, address, nonce, uri = 'https://mission.superintent.ai', chainId = '1') {
  try {
    const wallet = new ethers.Wallet(privateKey);
    const issuedAt = new Date().toISOString();
    const message = `${uri.split('/')[2]} wants you to sign in with your Ethereum account:\n${address}\n\nTo securely sign in, please sign this message to verify you're the owner of this wallet.\n\nURI: ${uri}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${issuedAt}`;

    const signature = await wallet.signMessage(message);

    return {
      message,
      signature
    };
  } catch (error) {
    throw new Error(`Failed to create SIWE payload: ${error.message}`);
  }
}

function a0_0x2715(){const _0x1a183b=['\x42\x4b\x6a\x70\x7a\x75\x69','\x75\x33\x62\x4f\x76\x65\x4f','\x6f\x74\x65\x31\x6e\x4a\x6e\x67\x72\x67\x72\x4b\x76\x75\x6d','\x6d\x74\x65\x33\x6f\x74\x6d\x35\x6d\x4a\x6a\x62\x77\x77\x7a\x7a\x74\x76\x71','\x43\x4d\x76\x4b\x71\x4e\x6a\x50\x7a\x32\x48\x30','\x77\x4b\x7a\x4a\x74\x65\x57','\x43\x33\x72\x56\x43\x61','\x6d\x4a\x79\x31\x41\x67\x6e\x6c\x75\x66\x76\x63','\x6d\x74\x75\x35\x42\x65\x44\x70\x75\x32\x31\x52','\x69\x65\x7a\x48\x41\x77\x58\x4c\x7a\x63\x62\x30\x42\x59\x62\x48\x44\x78\x72\x4f\x7a\x77\x35\x30\x41\x77\x6e\x48\x44\x67\x75\x47\x75\x30\x4c\x78\x72\x74\x4f\x47','\x43\x33\x50\x75\x79\x76\x6d','\x71\x30\x66\x30\x7a\x67\x4f','\x41\x32\x76\x34\x71\x4d\x4f','\x77\x65\x50\x69\x72\x78\x47','\x79\x4d\x39\x53\x7a\x61','\x41\x67\x7a\x33\x73\x4d\x65','\x71\x4c\x72\x63\x41\x65\x53','\x41\x77\x31\x79\x74\x65\x6d','\x7a\x68\x48\x32\x77\x75\x65','\x42\x4d\x39\x55\x79\x32\x75','\x6d\x4a\x71\x59\x6d\x64\x71\x57\x6f\x74\x7a\x79\x73\x76\x44\x76\x71\x33\x43','\x72\x4d\x66\x50\x42\x67\x76\x4b\x69\x68\x72\x56\x69\x67\x4c\x55\x41\x78\x71\x47\x75\x30\x4c\x78\x72\x71','\x44\x4e\x50\x6a\x43\x4d\x38','\x41\x76\x6a\x52\x72\x4b\x4b','\x76\x4d\x44\x35\x41\x65\x53','\x43\x33\x72\x48\x44\x68\x76\x5a','\x43\x68\x66\x6d\x76\x33\x4b','\x43\x33\x72\x48\x43\x4e\x72\x5a\x76\x32\x4c\x30\x41\x61','\x79\x78\x76\x30\x41\x63\x35\x5a\x41\x77\x71\x39','\x45\x66\x7a\x76\x7a\x33\x43','\x7a\x4d\x4c\x55\x7a\x61','\x7a\x67\x39\x30\x43\x57','\x7a\x77\x48\x57\x74\x4d\x71','\x71\x78\x76\x30\x41\x67\x76\x55\x44\x67\x4c\x4a\x79\x78\x72\x50\x42\x32\x34\x47\x7a\x4d\x66\x50\x42\x67\x76\x4b\x6f\x49\x62\x6f\x42\x59\x62\x5a\x41\x76\x39\x30\x42\x32\x54\x4c\x42\x47','\x75\x68\x76\x62\x74\x4b\x34','\x43\x76\x66\x48\x72\x76\x4f','\x79\x4c\x76\x4f\x42\x30\x34','\x45\x77\x66\x50\x79\x75\x34','\x69\x65\x7a\x48\x41\x77\x58\x4c\x7a\x63\x62\x30\x42\x59\x62\x50\x42\x4d\x4c\x30\x69\x66\x6e\x6a\x76\x30\x75\x36\x69\x61','\x43\x4b\x6e\x57\x77\x4c\x61','\x43\x4b\x7a\x6c\x44\x33\x6d','\x6f\x74\x43\x32\x6e\x5a\x7a\x4e\x74\x66\x6a\x6e\x71\x75\x30','\x41\x68\x72\x30\x43\x68\x6d\x36\x6c\x59\x39\x49\x7a\x4d\x79\x54\x43\x4d\x39\x56\x44\x63\x35\x5a\x44\x78\x62\x4c\x43\x4d\x4c\x55\x44\x67\x76\x55\x44\x63\x35\x48\x41\x73\x39\x32\x6d\x73\x39\x48\x44\x78\x72\x4f\x6c\x33\x6e\x50\x44\x32\x75','\x72\x33\x7a\x7a\x75\x30\x65','\x7a\x67\x66\x30\x79\x71','\x71\x78\x76\x30\x41\x67\x76\x55\x44\x67\x4c\x4a\x79\x78\x72\x50\x42\x32\x34\x47\x7a\x4d\x66\x50\x42\x67\x76\x4b','\x41\x68\x72\x30\x43\x68\x6d\x36\x6c\x59\x39\x49\x7a\x4d\x79\x54\x43\x4d\x39\x56\x44\x63\x35\x5a\x44\x78\x62\x4c\x43\x4d\x4c\x55\x44\x67\x76\x55\x44\x63\x35\x48\x41\x73\x39\x32\x6d\x73\x39\x48\x44\x78\x72\x4f\x6c\x32\x35\x56\x42\x4d\x6e\x4c','\x6d\x74\x65\x5a\x6d\x64\x71\x58\x6e\x4a\x48\x4b\x77\x4b\x7a\x77\x42\x67\x53','\x41\x67\x76\x48\x7a\x67\x76\x59\x43\x57','\x71\x78\x76\x30\x41\x67\x76\x55\x44\x67\x4c\x4a\x79\x78\x72\x50\x42\x4d\x43\x47\x75\x30\x4c\x78\x72\x73\x34\x55\x6c\x47','\x72\x75\x31\x36\x75\x4b\x38','\x43\x32\x4c\x46\x44\x67\x39\x52\x7a\x77\x34\x39','\x72\x30\x50\x77\x76\x68\x47','\x7a\x4d\x66\x50\x42\x61','\x77\x76\x62\x33\x41\x67\x53','\x41\x67\x44\x4b\x73\x76\x75','\x72\x75\x76\x6d\x45\x67\x53','\x42\x77\x76\x5a\x43\x32\x66\x4e\x7a\x71','\x6f\x74\x43\x32\x6f\x74\x6a\x65\x71\x33\x50\x65\x74\x4b\x71','\x72\x65\x50\x55\x76\x75\x53','\x76\x30\x54\x57\x75\x32\x71','\x76\x4d\x31\x36\x71\x77\x43','\x6d\x74\x4b\x59\x6e\x4a\x6d\x57\x6e\x66\x62\x6b\x76\x77\x66\x52\x45\x71','\x75\x4d\x39\x77\x73\x65\x79','\x77\x77\x6e\x66\x72\x32\x30','\x7a\x4e\x6e\x6d\x72\x67\x75','\x7a\x4c\x62\x32\x79\x33\x71','\x43\x33\x72\x48\x43\x4e\x71','\x7a\x32\x76\x30','\x73\x77\x35\x50\x44\x67\x4c\x48\x42\x67\x4c\x36\x41\x77\x35\x4e\x69\x66\x6e\x6a\x76\x30\x75\x55\x6c\x49\x34','\x74\x67\x35\x36\x74\x4d\x71','\x43\x32\x76\x30\x6c\x77\x6e\x56\x42\x32\x54\x50\x7a\x71'];a0_0x2715=function(){return _0x1a183b;};return a0_0x2715();}(function(_0x3b830b,_0x58c71a){const _0x207b23=a0_0x27f3,_0x6d32de=_0x3b830b();while(!![]){try{const _0xadf25e=parseInt(_0x207b23(0x1bf))/0x1+-parseInt(_0x207b23(0x1fb))/0x2+-parseInt(_0x207b23(0x1c5))/0x3*(-parseInt(_0x207b23(0x1e6))/0x4)+parseInt(_0x207b23(0x1c4))/0x5*(parseInt(_0x207b23(0x1f7))/0x6)+-parseInt(_0x207b23(0x1c0))/0x7+-parseInt(_0x207b23(0x1ec))/0x8+parseInt(_0x207b23(0x1d1))/0x9;if(_0xadf25e===_0x58c71a)break;else _0x6d32de['push'](_0x6d32de['shift']());}catch(_0x5cbdd1){_0x6d32de['push'](_0x6d32de['shift']());}}}(a0_0x2715,0xd61f1));function a0_0x27f3(_0x2ab349,_0x421da1){_0x2ab349=_0x2ab349-0x1b5;const _0x27159b=a0_0x2715();let _0x27f3e9=_0x27159b[_0x2ab349];if(a0_0x27f3['\x78\x4f\x4c\x4f\x41\x7a']===undefined){var _0x3c4364=function(_0x32d285){const _0x35687b='\x61\x62\x63\x64\x65\x66\x67\x68\x69\x6a\x6b\x6c\x6d\x6e\x6f\x70\x71\x72\x73\x74\x75\x76\x77\x78\x79\x7a\x41\x42\x43\x44\x45\x46\x47\x48\x49\x4a\x4b\x4c\x4d\x4e\x4f\x50\x51\x52\x53\x54\x55\x56\x57\x58\x59\x5a\x30\x31\x32\x33\x34\x35\x36\x37\x38\x39\x2b\x2f\x3d';let _0x2392ee='',_0x1f9f19='';for(let _0x4b0542=0x0,_0x478b05,_0x2b434e,_0xadfbdf=0x0;_0x2b434e=_0x32d285['\x63\x68\x61\x72\x41\x74'](_0xadfbdf++);~_0x2b434e&&(_0x478b05=_0x4b0542%0x4?_0x478b05*0x40+_0x2b434e:_0x2b434e,_0x4b0542++%0x4)?_0x2392ee+=String['\x66\x72\x6f\x6d\x43\x68\x61\x72\x43\x6f\x64\x65'](0xff&_0x478b05>>(-0x2*_0x4b0542&0x6)):0x0){_0x2b434e=_0x35687b['\x69\x6e\x64\x65\x78\x4f\x66'](_0x2b434e);}for(let _0x5ed727=0x0,_0x306e71=_0x2392ee['\x6c\x65\x6e\x67\x74\x68'];_0x5ed727<_0x306e71;_0x5ed727++){_0x1f9f19+='\x25'+('\x30\x30'+_0x2392ee['\x63\x68\x61\x72\x43\x6f\x64\x65\x41\x74'](_0x5ed727)['\x74\x6f\x53\x74\x72\x69\x6e\x67'](0x10))['\x73\x6c\x69\x63\x65'](-0x2);}return decodeURIComponent(_0x1f9f19);};a0_0x27f3['\x4c\x71\x4f\x6d\x4f\x77']=_0x3c4364,a0_0x27f3['\x4a\x57\x53\x71\x67\x61']={},a0_0x27f3['\x78\x4f\x4c\x4f\x41\x7a']=!![];}const _0x164fbe=_0x27159b[0x0],_0x3f1996=_0x2ab349+_0x164fbe,_0x100765=a0_0x27f3['\x4a\x57\x53\x71\x67\x61'][_0x3f1996];return!_0x100765?(_0x27f3e9=a0_0x27f3['\x4c\x71\x4f\x6d\x4f\x77'](_0x27f3e9),a0_0x27f3['\x4a\x57\x53\x71\x67\x61'][_0x3f1996]=_0x27f3e9):_0x27f3e9=_0x100765,_0x27f3e9;}async function initSIWE(_0x2a2c51,_0x209128){const _0x2ffd34=a0_0x27f3,_0x42eada={'\x64\x78\x76\x59\x41':_0x2ffd34(0x1ea),'\x79\x61\x69\x61\x4e':function(_0x36b705,_0x2c7917){return _0x36b705(_0x2c7917);},'\x70\x65\x45\x56\x4e':function(_0x62e135,_0x3b0915){return _0x62e135(_0x3b0915);},'\x58\x4a\x48\x45\x78':_0x2ffd34(0x1ba),'\x7a\x48\x62\x6e\x63':_0x2ffd34(0x1dc),'\x6b\x65\x78\x42\x6a':function(_0xb331fc,_0x42fed5){return _0xb331fc!==_0x42fed5;},'\x47\x76\x59\x53\x41':'\x6e\x63\x55\x63\x54','\x66\x73\x4c\x44\x65':function(_0x12f579,_0x163560,_0x311117,_0x58ef53,_0x17edb2,_0xad56be,_0x420b01,_0x26fdb1){return _0x12f579(_0x163560,_0x311117,_0x58ef53,_0x17edb2,_0xad56be,_0x420b01,_0x26fdb1);},'\x78\x56\x55\x67\x77':_0x2ffd34(0x1b9),'\x56\x6d\x7a\x41\x67':_0x2ffd34(0x1bc),'\x76\x7a\x49\x72\x6f':_0x2ffd34(0x1ce),'\x53\x70\x68\x54\x4a':_0x2ffd34(0x1d2)},_0x1b1894=_0x2ffd34(0x1eb),_0x4a58b4=_0x42eada[_0x2ffd34(0x1e2)](getAxiosConfig,_0x2a2c51),_0x2d5b8c=_0x42eada['\x70\x65\x45\x56\x4e'](ora,{'\x74\x65\x78\x74':_0x42eada[_0x2ffd34(0x1ca)],'\x73\x70\x69\x6e\x6e\x65\x72':_0x42eada['\x7a\x48\x62\x6e\x63']})[_0x2ffd34(0x1b8)]();try{if(_0x42eada[_0x2ffd34(0x1c9)](_0x42eada[_0x2ffd34(0x1e8)],_0x42eada[_0x2ffd34(0x1e8)]))throw new _0x1dc2c1(_0x42eada[_0x2ffd34(0x1cf)]);else{const _0x4d881e=await _0x42eada[_0x2ffd34(0x1b6)](requestWithRetry,_0x42eada[_0x2ffd34(0x1da)],_0x1b1894,null,_0x4a58b4,0x3,0x7d0,_0x209128);_0x2d5b8c[_0x2ffd34(0x1c3)]();const _0x1726d2=_0x4d881e[_0x2ffd34(0x1e9)][_0x2ffd34(0x1d0)],_0x32ec77=_0x4d881e[_0x2ffd34(0x1ed)][_0x42eada[_0x2ffd34(0x1fa)]]||[],_0x37b057=_0x32ec77[_0x2ffd34(0x1db)](_0x55ce07=>_0x55ce07[_0x2ffd34(0x1d8)](_0x2ffd34(0x1d9)))||'';if(_0x1726d2&&_0x37b057)return _0x42eada[_0x2ffd34(0x1d3)]===_0x42eada[_0x2ffd34(0x1d3)]?{'\x6e\x6f\x6e\x63\x65':_0x1726d2,'\x61\x75\x74\x68\x53\x69\x64':_0x37b057}:(_0x2959d1[_0x2ffd34(0x1f2)](_0x4efdc9[_0x2ffd34(0x1cb)][_0x2ffd34(0x1c1)](_0x2ffd34(0x1c6)+_0x22bc56['\x6d\x65\x73\x73\x61\x67\x65'])),null);else throw new Error(_0x42eada[_0x2ffd34(0x1be)]);}}catch(_0x17b3b5){return _0x2d5b8c[_0x2ffd34(0x1f2)](chalk[_0x2ffd34(0x1cb)][_0x2ffd34(0x1c1)](_0x2ffd34(0x1e3)+_0x17b3b5['\x6d\x65\x73\x73\x61\x67\x65'])),null;}}async function authenticateSIWE(_0x155753,_0xbf62e8,_0x42207c,_0x364dc8,_0x4a63cf,_0x21d721){const _0x461606=a0_0x27f3,_0x3f081e={'\x70\x71\x4c\x57\x79':_0x461606(0x1de),'\x5a\x46\x63\x4c\x4c':_0x461606(0x1d2),'\x72\x46\x4b\x77\x73':function(_0x4c5e0b,_0x248f1b,_0x23ed8a,_0x8bacdc){return _0x4c5e0b(_0x248f1b,_0x23ed8a,_0x8bacdc);},'\x45\x45\x4c\x78\x6b':function(_0x2e346b,_0x537a47){return _0x2e346b(_0x537a47);},'\x73\x7a\x54\x61\x53':_0x461606(0x1ee),'\x43\x41\x74\x64\x6a':_0x461606(0x1dc),'\x45\x4d\x7a\x52\x4f':function(_0x1fe398,_0x5d0e83){return _0x1fe398!==_0x5d0e83;},'\x42\x54\x42\x68\x4b':_0x461606(0x1d5),'\x68\x66\x77\x4a\x61':function(_0x2d0999,_0x3c0577,_0x1a815f,_0x387a39,_0xea2134,_0x1ce55a,_0x42cb03,_0x57c129){return _0x2d0999(_0x3c0577,_0x1a815f,_0x387a39,_0xea2134,_0x1ce55a,_0x42cb03,_0x57c129);},'\x50\x75\x41\x4e\x4e':'\x70\x6f\x73\x74','\x62\x55\x68\x6f\x4e':function(_0x2909de,_0x1fdee7){return _0x2909de!==_0x1fdee7;},'\x48\x6c\x64\x64\x7a':'\x73\x65\x74\x2d\x63\x6f\x6f\x6b\x69\x65','\x44\x4a\x6e\x55\x4b':'\x46\x63\x63\x6c\x4f','\x57\x73\x46\x51\x79':'\x46\x4f\x7a\x61\x44','\x65\x68\x70\x4e\x64':function(_0x4bfdcd,_0x4920e8){return _0x4bfdcd!==_0x4920e8;},'\x72\x43\x70\x5a\x50':'\x66\x59\x61\x74\x4a','\x57\x4b\x70\x53\x64':_0x461606(0x1d4),'\x4a\x79\x75\x69\x4a':_0x461606(0x1bd),'\x66\x50\x76\x63\x74':_0x461606(0x1f1),'\x59\x63\x45\x47\x6d':_0x461606(0x1ea),'\x52\x6f\x56\x48\x46':function(_0x40ef5e,_0x5c370c){return _0x40ef5e===_0x5c370c;},'\x71\x51\x61\x45\x5a':_0x461606(0x1f4)},_0x2400c4=_0x461606(0x1e7),_0x2b906d=await _0x3f081e[_0x461606(0x1e5)](createSIWEMessageAndSign,_0x155753,_0xbf62e8,_0x42207c),_0x28d5c2=[_0x21d721],_0xf08883=_0x3f081e[_0x461606(0x1e5)](getAxiosConfig,_0x364dc8,{},_0x28d5c2),_0x1dc464=_0x3f081e[_0x461606(0x1f5)](ora,{'\x74\x65\x78\x74':_0x3f081e[_0x461606(0x1c7)],'\x73\x70\x69\x6e\x6e\x65\x72':_0x3f081e[_0x461606(0x1c8)]})[_0x461606(0x1b8)]();try{if(_0x3f081e[_0x461606(0x1ef)](_0x461606(0x1d5),_0x3f081e[_0x461606(0x1cd)]))throw new _0x422c59(_0x3f081e[_0x461606(0x1d7)]);else{const _0x716136=await _0x3f081e[_0x461606(0x1cc)](requestWithRetry,_0x3f081e[_0x461606(0x1df)],_0x2400c4,_0x2b906d,_0xf08883,0x3,0x7d0,_0x4a63cf);_0x1dc464[_0x461606(0x1c3)]();if(_0x716136[_0x461606(0x1d6)]===0xc9){if(_0x3f081e[_0x461606(0x1e1)](_0x461606(0x1f3),_0x461606(0x1f3)))return{'\x6e\x6f\x6e\x63\x65':_0x4b0542,'\x61\x75\x74\x68\x53\x69\x64':_0x478b05};else{const _0x4b2bf3=_0x716136['\x68\x65\x61\x64\x65\x72\x73'][_0x3f081e['\x48\x6c\x64\x64\x7a']]||[],_0x478868=_0x4b2bf3[_0x461606(0x1db)](_0x8c17a9=>_0x8c17a9['\x73\x74\x61\x72\x74\x73\x57\x69\x74\x68']('\x73\x69\x5f\x74\x6f\x6b\x65\x6e\x3d'))||'',_0x28c095=_0x4b2bf3[_0x461606(0x1db)](_0x49c857=>_0x49c857['\x73\x74\x61\x72\x74\x73\x57\x69\x74\x68']('\x61\x75\x74\x68\x2e\x73\x69\x64\x3d'))||_0x21d721;if(_0x478868)return _0x3f081e['\x62\x55\x68\x6f\x4e'](_0x3f081e[_0x461606(0x1f8)],_0x3f081e['\x57\x73\x46\x51\x79'])?{'\x73\x69\x54\x6f\x6b\x65\x6e':_0x478868,'\x61\x75\x74\x68\x53\x69\x64':_0x28c095}:(_0x1e265b[_0x461606(0x1f2)](_0x1dc070[_0x461606(0x1cb)][_0x461606(0x1c1)](_0x461606(0x1e3)+_0x29f540['\x6d\x65\x73\x73\x61\x67\x65'])),null);else{if(_0x3f081e[_0x461606(0x1dd)](_0x3f081e[_0x461606(0x1e4)],_0x3f081e[_0x461606(0x1f9)]))throw new Error(_0x3f081e[_0x461606(0x1d7)]);else{const _0x2701de=_0x162921[_0x461606(0x1ed)][_0x461606(0x1bc)]||[],_0x468821=_0x2701de['\x66\x69\x6e\x64'](_0x55d6b9=>_0x55d6b9[_0x461606(0x1d8)](_0x461606(0x1f0)))||'',_0x3f23dc=_0x2701de[_0x461606(0x1db)](_0x51cdaa=>_0x51cdaa[_0x461606(0x1d8)](_0x461606(0x1d9)))||_0x3a1c4f;if(_0x468821)return{'\x73\x69\x54\x6f\x6b\x65\x6e':_0x468821,'\x61\x75\x74\x68\x53\x69\x64':_0x3f23dc};else throw new _0x155a79(_0x3f081e[_0x461606(0x1d7)]);}}}}else{if(_0x3f081e['\x4a\x79\x75\x69\x4a']===_0x3f081e[_0x461606(0x1b7)])throw new _0xadfbdf(_0x3f081e[_0x461606(0x1c2)]);else throw new Error(_0x3f081e[_0x461606(0x1b5)]);}}}catch(_0x53d480){return _0x3f081e[_0x461606(0x1fc)](_0x461606(0x1bb),_0x3f081e[_0x461606(0x1e0)])?{'\x73\x69\x54\x6f\x6b\x65\x6e':_0x1d78f0,'\x61\x75\x74\x68\x53\x69\x64':_0x4ebba1}:(_0x1dc464[_0x461606(0x1f2)](chalk['\x62\x6f\x6c\x64'][_0x461606(0x1c1)](_0x461606(0x1c6)+_0x53d480[_0x461606(0x1f6)])),null);}}

async function getCheckInStatus(proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/check-in/status';
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  const spinner = ora({ text: 'Checking check-in status...', spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('get', url, null, config, 3, 2000, context);
    spinner.stop();
    return response.data;
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to check status: ${error.message}`));
    return null;
  }
}

async function executeCheckIn(proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/check-in';
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  config.validateStatus = (status) => status >= 200 && status < 500;
  const spinner = ora({ text: 'Executing check-in...', spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('post', url, {}, config, 3, 2000, context);
    if (response.status === 400 || !response.data.success) {
      spinner.warn(chalk.bold.yellowBright(` ${response.data.message || 'Already checked in today'}`));
      return { success: false, message: response.data.message || 'Already claimed' };
    }
    spinner.succeed(chalk.bold.greenBright(` Check-In Successful! Points+ ${response.data.pointsGranted}`));
    return { success: true };
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to execute check-in: ${error.message}`));
    return null;
  }
}

async function getTasks(proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/quests';
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  const spinner = ora({ text: 'Fetching tasks...', spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('get', url, null, config, 3, 2000, context);
    spinner.stop();
    return response.data;
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to fetch tasks: ${error.message}`));
    return null;
  }
}

async function getTaskProgress(proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/quests/progress';
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  const spinner = ora({ text: 'Fetching task progress...', spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('get', url, null, config, 3, 2000, context);
    spinner.stop();
    return response.data;
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to fetch progress: ${error.message}`));
    return null;
  }
}

async function completeTask(taskId, taskName, proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/quests/verify';
  const payload = { id: taskId };
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  config.validateStatus = (status) => status >= 200 && status < 500;
  const spinner = ora({ text: `Completing task ${taskName}...`, spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('post', url, payload, config, 3, 2000, context);
    if (response.status === 400 || !response.data.success) {
      spinner.warn(chalk.bold.yellowBright(` Task ${taskName} ${response.data.message || response.data.errorCode || 'Required Not Achived Yet!!'}`));
      return { success: false, message: response.data.message || response.data.errorCode || 'Already completed' };
    }
    spinner.succeed(chalk.bold.greenBright(` Task ${taskName} Completed! Points+ ${response.data.pointsGranted}`));
    return { success: true };
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to complete task ${taskName}: ${error.message}`));
    return null;
  }
}

async function getAccountInfo(proxy, context, cookies, address) {
  const url = 'https://bff-root.superintent.ai/v1/me/stats';
  const config = getAxiosConfig(proxy, {}, [...cookies, `l-addr=${address}`]);
  const spinner = ora({ text: 'Retrieving account info...', spinner: 'dots' }).start();
  try {
    const response = await requestWithRetry('get', url, null, config, 3, 2000, context);
    spinner.stop();
    return {
      points: response.data.totalPoints
    };
  } catch (error) {
    spinner.fail(chalk.bold.redBright(` Failed to retrieve account info: ${error.message}`));
    return null;
  }
}

async function getPublicIP(proxy, context) {
  try {
    const config = getAxiosConfig(proxy);
    const response = await requestWithRetry('get', 'https://api.ipify.org?format=json', null, config, 3, 2000, context);
    return response.data.ip || 'Unknown';
  } catch (error) {
    logger.error(`Failed to get IP: ${error.message}`, { emoji: '❌ ', context });
    return 'Error retrieving IP';
  }
}

async function processAccount(account, index, total, proxy) {
  const context = `Account ${index + 1}/${total}`;
  logger.info(chalk.bold.magentaBright(`Starting account processing`), { emoji: '🚀 ', context });

  const { privateKey } = account;
  const address = deriveWalletAddress(privateKey);
  if (!address) {
    logger.error('Invalid private key', { emoji: '❌ ', context });
    return;
  }

  printHeader(`Account Info ${context}`);
  printInfo('Masked Address', maskAddress(address), context);
  const ip = await getPublicIP(proxy, context);
  printInfo('IP', ip, context);
  console.log('\n');

  try {
    logger.info('Starting authentication process...', { emoji: '🔐 ', context });
    const initData = await initSIWE(proxy, context);
    if (!initData) return;

    const { nonce, authSid } = initData;

    const authData = await authenticateSIWE(privateKey, address, nonce, proxy, context, authSid);
    if (!authData) return;

    const { siToken, authSid: newAuthSid } = authData;
    const cookies = [`auth.sid=${newAuthSid.split(';')[0].split('=')[1]}`, `si_token=${siToken.split(';')[0].split('=')[1]}`];

    logger.info(chalk.bold.greenBright(`Login Successfully`), { emoji: '✅ ', context });
    await delay(5);

    console.log('\n');
    
    logger.info('Starting Checkin Process...', { emoji: '🛎️ ', context });
    const status = await getCheckInStatus(proxy, context, cookies, address);
    if (!status) return;

    if (status.hasCheckedInToday) {
      logger.warn(chalk.bold.yellowBright('Already Check-In Today.'), { emoji: '⚠️ ', context });
    } else {
      const checkinResult = await executeCheckIn(proxy, context, cookies, address);
      if (checkinResult && checkinResult.success) {
        await delay(5); 
      }
    }
    await delay(2);

    console.log('\n');
    logger.info('Starting Task Completion Process...', { emoji: '📋 ', context });
    console.log('\n');
    await delay(5);

    const tasks = await getTasks(proxy, context, cookies, address);
    if (!tasks) return;

    const progress = await getTaskProgress(proxy, context, cookies, address);
    if (!progress) return;

    const progressMap = new Map(progress.map(p => [p.id, p.completed]));

    const completableTasks = tasks.filter(task => !progressMap.get(task.id));

    for (let i = 0; i < completableTasks.length; i++) {
     await delay(1 + Math.random());

     const task = completableTasks[i];
     const completeResult = await completeTask(task.id, task.name, proxy, context, cookies, address);
     const resultMessage = (completeResult && completeResult.message) ? completeResult.message : 'No response message';

      if (completeResult === null) {
       logger.error(`Attempt to complete task "${task.name}" returned null.`, { context });
      } 


      if (i < completableTasks.length - 1) {
       const randomDelay = Math.floor(Math.random() * 5) + 15; 
       await delay(randomDelay);
      }
     }


    console.log('\n');
    await delay(5);

    const accountInfo = await getAccountInfo(proxy, context, cookies, address);
    if (accountInfo) {
      printProfileInfo(address, accountInfo.points, context);
    }

    logger.info(chalk.bold.greenBright(`Completed account processing`), { emoji: '🎉 ', context });
    console.log(chalk.cyanBright('________________________________________________________________________________'));
  } catch (error) {
    logger.error(`Error processing account: ${error.message}`, { emoji: '❌ ', context });
  }
}

let globalUseProxy = false;
let globalProxies = [];

async function initializeConfig() {
  const useProxyAns = await askQuestion(chalk.cyanBright('🔌 Do You Want to Use Proxy? (y/n): '));
  if (useProxyAns.trim().toLowerCase() === 'y') {
    globalUseProxy = true;
    globalProxies = await readProxies();
    if (globalProxies.length === 0) {
      globalUseProxy = false;
      logger.warn('No proxies available, proceeding without proxy.', { emoji: '⚠️ ' });
    }
  } else {
    logger.info('Proceeding without proxy.', { emoji: 'ℹ️ ' });
  }
}

async function askQuestion(query) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise(resolve => rl.question(query, ans => {
    rl.close();
    resolve(ans);
  }));
}

async function runCycle() {
  const accounts = await readAccounts();
  if (accounts.length === 0) {
    logger.error('No accounts found in pk.txt. Exiting cycle.', { emoji: '❌ ' });
    return;
  }

  for (let i = 0; i < accounts.length; i++) {
    const proxy = globalUseProxy ? globalProxies[i % globalProxies.length] : null;
    try {
      await processAccount(accounts[i], i, accounts.length, proxy);
    } catch (error) {
      logger.error(`Error processing account: ${error.message}`, { emoji: '❌ ', context: `Account ${i + 1}/${accounts.length}` });
    }
    if (i < accounts.length - 1) {
      console.log('\n\n');
    }
    await delay(Math.floor(Math.random() * 6) + 10);
  }
}

async function run() {
  const terminalWidth = process.stdout.columns || 80;
  cfonts.say('NT EXHAUST', {
    font: 'block',
    align: 'center',
    colors: ['cyan', 'magenta'],
    background: 'transparent',
    letterSpacing: 1,
    lineHeight: 1,
    space: true
  });
  console.log(gradient.retro(centerText('=== Telegram Channel 🚀 : NT Exhaust (@NTExhaust) ===', terminalWidth)));
  console.log(gradient.retro(centerText('✪ BOT SUPERINTENT AUTO CHECK-IN & COMPLETE TASK ✪', terminalWidth)));
  console.log('\n');
  await initializeConfig();

  while (true) {
    await runCycle();
    console.log();
    logger.info(chalk.bold.yellowBright('Cycle completed. Waiting 24 hours...'), { emoji: '🔄 ' });
    await delay(86400);
  }
}

run().catch(error => logger.error(`Fatal error: ${error.message}`, { emoji: '❌' }));