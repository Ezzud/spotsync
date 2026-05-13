import { error } from "../utils/logger";

export type WebhookConfig = {
  enabled: boolean;
  url: string;
};

/**
 * Send error notifications to a webhook.
 */
export class WebhookNotifier {
  private config: WebhookConfig;

  constructor(config: WebhookConfig) {
    this.config = config;
  }

  /**
   * Notify an error payload.
   * @param error Error instance or string.
   * @param context Extra context for the error.
   */
  async notifyError(notifyError: unknown, context?: Record<string, unknown>): Promise<void> {
    if (!this.config.enabled || !this.config.url) {
      return;
    }

    const payload = {
      message: notifyError instanceof Error ? notifyError.message : String(notifyError),
      stack: notifyError instanceof Error ? notifyError.stack : undefined,
      context,
      timestamp: new Date().toISOString()
    };

    try {
      await fetch(this.config.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      error("(Webhook/Post)", this.config.url, err);
    }
  }
}
