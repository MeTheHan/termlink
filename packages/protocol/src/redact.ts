export interface RedactResult {
  text: string;
  redactedCount: number;
}

const SECRET_RULES: Array<{ name: string; pattern: RegExp; replacement: string }> = [
  {
    name: 'private-key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]'
  },
  {
    name: 'github-token',
    pattern: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]'
  },
  {
    name: 'github-pat',
    pattern: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
    replacement: '[REDACTED_GITHUB_TOKEN]'
  },
  {
    name: 'aws-access-key',
    pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED_AWS_KEY]'
  },
  {
    name: 'stripe-key',
    pattern: /\b(sk|rk)_(live|test)_[0-9a-zA-Z]{16,}\b/g,
    replacement: '[REDACTED_STRIPE_KEY]'
  },
  {
    name: 'anthropic-key',
    pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
    replacement: '[REDACTED_API_KEY]'
  },
  {
    name: 'openai-key',
    pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g,
    replacement: '[REDACTED_API_KEY]'
  },
  {
    name: 'google-api-key',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replacement: '[REDACTED_GOOGLE_KEY]'
  },
  {
    name: 'slack-token',
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    replacement: '[REDACTED_SLACK_TOKEN]'
  },
  {
    name: 'npm-token',
    pattern: /\bnpm_[A-Za-z0-9]{30,}\b/g,
    replacement: '[REDACTED_NPM_TOKEN]'
  },
  {
    name: 'termlink-token',
    pattern: /\btl_[0-9a-f]{32,}\b/gi,
    replacement: '[REDACTED_TERMLINK_TOKEN]'
  },
  {
    name: 'db-url-credentials',
    pattern: /\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/([^:\s/@]+):([^@\s/]+)@/gi,
    replacement: '$1://$2:[REDACTED_PASSWORD]@'
  },
  {
    name: 'bearer-jwt',
    pattern: /\bBearer\s+eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: 'Bearer [REDACTED_JWT]'
  },
  {
    name: 'env-secret-assignment',
    pattern: /^([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*)(["']?)(?!\[REDACTED_)([^\s"'#]{8,})\2/gm,
    replacement: '$1$2[REDACTED_SECRET]$2'
  }
];

/**
 * Redacts high-confidence secrets, tokens, private keys, and credentialed URLs
 * before terminal output is sent back to cloud browser AIs.
 */
export function redactSecrets(input: string): RedactResult {
  let text = input;
  let redactedCount = 0;

  for (const rule of SECRET_RULES) {
    text = text.replace(rule.pattern, (...args) => {
      redactedCount++;
      // Support capture group replacements like $1, $2
      const fullMatch = args[0] as string;
      if (!rule.replacement.includes('$')) return rule.replacement;
      return fullMatch.replace(new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '')), rule.replacement);
    });
  }

  return { text, redactedCount };
}
