export interface ImportedRequest {
  url: string;
  method: string;
  headers: Array<{ name: string; value: string }>;
  body?: string;
}

export function parseCopiedRequest(input: string): ImportedRequest {
  const text = input.trim();
  if (/^curl\b/i.test(text)) return parseCurl(text);
  if (/\bfetch\s*\(/i.test(text)) return parseFetch(text);
  if (/\bInvoke-WebRequest\b/i.test(text)) return parsePowerShell(text);
  throw new Error('Unsupported request format. Paste cURL, PowerShell, or fetch copied from Chrome.');
}

function parseCurl(input: string): ImportedRequest {
  const tokens = shellTokens(input.replace(/\\\r?\n/g, ' '));
  let url = '';
  let method = 'GET';
  let body: string | undefined;
  const headers: ImportedRequest['headers'] = [];
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index] ?? '';
    const next = tokens[index + 1];
    if (['-X', '--request'].includes(token) && next) {
      method = next.toUpperCase();
      index += 1;
    } else if (['-H', '--header'].includes(token) && next) {
      const separator = next.indexOf(':');
      if (separator > 0) {
        headers.push({ name: next.slice(0, separator).trim(), value: next.slice(separator + 1).trim() });
      }
      index += 1;
    } else if (['-d', '--data', '--data-raw', '--data-binary'].includes(token) && next !== undefined) {
      body = next;
      if (method === 'GET') method = 'POST';
      index += 1;
    } else if (!token.startsWith('-') && !url) {
      url = token;
    }
  }
  return finish(url, method, headers, body);
}

function parseFetch(input: string): ImportedRequest {
  const urlMatch = input.match(/fetch\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/i);
  const url = urlMatch ? decodeString(urlMatch[2] ?? '', urlMatch[1] ?? '"') : '';
  const method = input.match(/["']?method["']?\s*:\s*["']([^"']+)["']/i)?.[1] ?? 'GET';
  const bodyMatch = input.match(
    /["']?body["']?\s*:\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/i,
  );
  const body = bodyMatch ? decodeString(bodyMatch[2] ?? '', bodyMatch[1] ?? '"') : undefined;
  const headers: ImportedRequest['headers'] = [];
  const headersMatch = input.match(/["']?headers["']?\s*:\s*(\{[\s\S]*?\})/i);
  if (headersMatch?.[1]) {
    try {
      const parsed = JSON.parse(headersMatch[1]) as Record<string, unknown>;
      for (const [name, value] of Object.entries(parsed)) headers.push({ name, value: String(value) });
    } catch {
      for (const match of headersMatch[1].matchAll(/["']([^"']+)["']\s*:\s*["']([^"']*)["']/g)) {
        headers.push({ name: match[1] ?? '', value: match[2] ?? '' });
      }
    }
  }
  return finish(url, method, headers, body);
}

function parsePowerShell(input: string): ImportedRequest {
  const url = input.match(/-Uri\s+(["'])([\s\S]*?)\1/i)?.[2] ?? '';
  const method = input.match(/-Method\s+["']?([A-Za-z]+)["']?/i)?.[1] ?? 'GET';
  const bodyMatch = input.match(/-Body\s+(["'])([\s\S]*?)\1(?:\s|`|$)/i);
  const headers: ImportedRequest['headers'] = [];
  const headerBlock = input.match(/-Headers\s+@\{([\s\S]*?)\}/i)?.[1] ?? '';
  for (const match of headerBlock.matchAll(/["']([^"']+)["']\s*=\s*["']([^"']*)["']/g)) {
    headers.push({ name: match[1] ?? '', value: match[2] ?? '' });
  }
  const contentType = input.match(/-ContentType\s+["']([^"']+)["']/i)?.[1];
  if (contentType && !headers.some((header) => header.name.toLowerCase() === 'content-type')) {
    headers.push({ name: 'Content-Type', value: contentType });
  }
  return finish(url, method, headers, bodyMatch?.[2]?.replace(/`"/g, '"'));
}

function finish(
  url: string,
  method: string,
  headers: ImportedRequest['headers'],
  body?: string,
): ImportedRequest {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('The copied request does not contain a valid URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http(s) requests are supported.');
  return { url: parsed.href, method: method.toUpperCase(), headers, body };
}

function decodeString(value: string, quote: string): string {
  if (quote === '"') {
    try {
      return JSON.parse(`"${value}"`) as string;
    } catch {
      return value;
    }
  }
  return value.replace(/\\'/g, "'").replace(/\\`/g, '`').replace(/\\n/g, '\n');
}

function shellTokens(input: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let quote = '';
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] ?? '';
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && index + 1 < input.length) token += input[++index];
      else token += char;
    } else if (char === '"' || char === "'") quote = char;
    else if (/\s/.test(char)) {
      if (token) {
        tokens.push(token);
        token = '';
      }
    } else if (char === '\\' && index + 1 < input.length) token += input[++index];
    else token += char;
  }
  if (token) tokens.push(token);
  return tokens;
}
