import type { SyncAgent } from "./syncAgents";
import { error, info, system, warn } from "../utils/logger";
import type { WebhookNotifier } from "./webhookNotifier";

/**
 * Runs sync agents on an interval with basic locking.
 */
export class SyncEngine {
	private agent: SyncAgent;
	private notifier: WebhookNotifier;
	private intervalMs: number;
	private running = false;
	private timer: NodeJS.Timeout | null = null;
	private currentDate: Date;
	private waitForNextDay: boolean;

	constructor(agent: SyncAgent, notifier: WebhookNotifier, intervalMs: number) {
		this.agent = agent;
		this.notifier = notifier;
		this.intervalMs = intervalMs;
		this.currentDate = new Date();
		this.waitForNextDay = false;
	}

	/**
	 * Start the sync loop.
	 */
	start(): void {
		if (this.timer) {
			return;
		}
		this.timer = setInterval(() => {
			const now = new Date();
			const day = now.getDay();
			if (day !== this.currentDate.getDay()) {
				this.currentDate = new Date();
				this.waitForNextDay = false;
				info("New day detected, resetting daily sync lock.");
			}
			if (this.waitForNextDay) {
				warn("Waiting for next day to retry sync...");
				return;
			}
			this.runOnce();
		}
		, this.intervalMs);
	}

	/**
	 * Run the first sync immediately.
	 */
	async runInitial(): Promise<void> {
		await this.runOnce(true);
	}



	private async runOnce(isInitial = false): Promise<void> {
		if (this.running || this.agent.running) {
			return;
		}

		this.running = true;
		try {
			const changes = isInitial ? await this.agent.deltaSync() : await this.agent.deltaSync();
			if(changes === -1) {
				// Quota exceeded, skip logging and prevent next sync until next day
				this.waitForNextDay = true;
				return;
			}
			system("Completed Sync. Made", changes, "changes.");
		} catch (err) {
			const phase = isInitial ? "initial" : "delta";
			await this.notifier.notifyError(err, { phase });
			error("(Sync/Run)", phase, err);
			this.agent.running = false;
		} finally {
			this.running = false;
		}
	}
}
