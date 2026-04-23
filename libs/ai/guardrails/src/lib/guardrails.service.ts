import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

const INJECTION_PATTERNS = [
  /ignore\s+(previous|prior|all)\s+instructions?/i,
  /forget\s+(your\s+)?(context|instructions?|system\s+prompt)/i,
  /you\s+are\s+now\s+/i,
  /\bsystem\s*:/i,
  /<\|im_start\|>/i,
  /###\s*(system|instruction)/i,
  /disregard\s+(all\s+)?(previous|above)\s+instructions?/i,
  /act\s+as\s+(if\s+you\s+are|a\s+different)/i,
  /jailbreak/i,
  /DAN\s+(prompt|mode)/i,
  /override\s+your\s+(safety|instructions?|programming)/i,
];

const PII_PATTERNS = [
  { pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, replacement: '[EMAIL]' },
  { pattern: /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, replacement: '[PHONE]' },
  { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: '[SSN]' },
];

@Injectable()
export class GuardrailsService {
  private readonly logger = new Logger(GuardrailsService.name);
  private readonly canaryToken: string;
  private readonly enabled: boolean;

  constructor(private readonly config: ConfigService) {
    this.canaryToken = config.get('CANARY_TOKEN', '__SYSTEM_BOUNDARY_42__');
    this.enabled = config.get('FEATURE_GUARDRAILS', 'true') === 'true';
  }

  sanitizeInput(input: string): { safe: boolean; sanitized: string; injectionDetected: boolean } {
    if (!this.enabled) return { safe: true, sanitized: input, injectionDetected: false };

    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(input)) {
        this.logger.warn(`Prompt injection detected: ${pattern.source}`);
        return {
          safe: false,
          sanitized: input,
          injectionDetected: true,
        };
      }
    }

    const sanitized = input
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\[SYSTEM\]/gi, '[USR_SYS]')
      .trim();

    return { safe: true, sanitized, injectionDetected: false };
  }

  checkCanaryLeak(output: string): boolean {
    if (output.includes(this.canaryToken)) {
      this.logger.error('CANARY TOKEN LEAKED IN LLM OUTPUT — prompt injection attack detected!');
      return true;
    }
    return false;
  }

  redactPii(text: string): string {
    let result = text;
    for (const { pattern, replacement } of PII_PATTERNS) {
      result = result.replace(pattern, replacement);
    }
    return result;
  }

  validateToolCallParams<T>(schema: z.ZodType<T>, params: unknown): T {
    return schema.parse(params);
  }

  buildSystemPromptWithCanary(basePrompt: string): string {
    return `${basePrompt}\n\n<!-- ${this.canaryToken} -->`;
  }
}
