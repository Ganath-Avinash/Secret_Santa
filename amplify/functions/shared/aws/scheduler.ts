import {
  ConflictException, CreateScheduleCommand, DeleteScheduleCommand, ResourceNotFoundException, UpdateScheduleCommand, type SchedulerClient,
} from '@aws-sdk/client-scheduler';
import type { Scheduler } from '../ports';

export const SCHEDULE_TZ = 'Asia/Kolkata';
const IST_OFFSET_MS = 19_800_000;

/** `at(yyyy-mm-ddThh:mm:ss)` in the schedule's time zone. */
export const atExpression = (d: Date): string => `at(${new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 19)})`;

export interface SchedulerConfig {
  groupName: string;
  /** The jobs Lambda. */
  targetArn: string;
  /** Role Scheduler assumes to invoke the target. Only the jobs Lambda may be invoked with it. */
  roleArn: string;
  /** Optional queue for events Scheduler could not deliver. */
  deadLetterArn?: string;
}

/** EventBridge Scheduler adapter. One-time schedules delete themselves after they run (ActionAfterCompletion: DELETE). */
export class AwsScheduler implements Scheduler {
  constructor(private readonly client: Pick<SchedulerClient, 'send'>, private readonly cfg: SchedulerConfig) {}

  private params(name: string, at: Date, payload: Record<string, unknown>) {
    return {
      Name: name,
      GroupName: this.cfg.groupName,
      ScheduleExpression: atExpression(at),
      ScheduleExpressionTimezone: SCHEDULE_TZ,
      FlexibleTimeWindow: { Mode: 'OFF' as const },
      ActionAfterCompletion: 'DELETE' as const,
      Target: {
        Arn: this.cfg.targetArn,
        RoleArn: this.cfg.roleArn,
        Input: JSON.stringify(payload),
        RetryPolicy: { MaximumRetryAttempts: 3, MaximumEventAgeInSeconds: 3600 },
        ...(this.cfg.deadLetterArn ? { DeadLetterConfig: { Arn: this.cfg.deadLetterArn } } : {}),
      },
    };
  }

  async upsert(name: string, at: Date, payload: Record<string, unknown>): Promise<void> {
    const p = this.params(name, at, payload);
    try {
      await this.client.send(new CreateScheduleCommand(p));
    } catch (e) {
      if (e instanceof ConflictException || (e instanceof Error && e.name === 'ConflictException')) await this.client.send(new UpdateScheduleCommand(p));
      else throw e;
    }
  }

  async remove(name: string): Promise<void> {
    try {
      await this.client.send(new DeleteScheduleCommand({ Name: name, GroupName: this.cfg.groupName }));
    } catch (e) {
      if (e instanceof ResourceNotFoundException || (e instanceof Error && e.name === 'ResourceNotFoundException')) return;
      throw e;
    }
  }
}
