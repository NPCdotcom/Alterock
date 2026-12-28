import { randomUUID } from "node:crypto";
import type {
  CanonicalIssue,
  ExternalLinkRecord,
  InquiryLabelAssignment,
  InquiryRecord,
  IntakeJobRecord,
  IntakeRepository,
  IntakeWorkerRepository,
  OutboxEventRecord,
  SourceEventRecord,
  TransitionRecord,
  WorkerFailureCategory,
} from "./types.js";

export class InMemoryIntakeRepository implements IntakeRepository, IntakeWorkerRepository {
  readonly events = new Map<string, SourceEventRecord>();
  readonly jobs = new Map<string, IntakeJobRecord>();
  readonly inquiries = new Map<string, InquiryRecord>();
  readonly inquiryByNaturalKey = new Map<string, string>();
  readonly links = new Map<string, ExternalLinkRecord>();
  readonly linkByInquiryId = new Map<string, string>();
  readonly outbox: OutboxEventRecord[] = [];
  readonly transitions: TransitionRecord[] = [];
  failNextWrite = false;

  async acceptAtomic(input: {
    event: {
      tenantId: string;
      spaceKey: string;
      projectKey: string;
      issueKey: string;
      eventType: string;
    };
    routing: {
      productIds: string[];
      githubTarget: SourceEventRecord["githubTarget"];
    };
    sourceEventKey: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; record: SourceEventRecord; job: IntakeJobRecord }
    | { outcome: "duplicate"; record: SourceEventRecord }
  > {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error("simulated persistence failure");
    }

    const existing = this.events.get(input.sourceEventKey);
    if (existing) {
      return { outcome: "duplicate", record: existing };
    }

    const record: SourceEventRecord = {
      sourceEventKey: input.sourceEventKey,
      receiptId: randomUUID(),
      correlationId: input.correlationId,
      tenantId: input.event.tenantId,
      spaceKey: input.event.spaceKey,
      projectKey: input.event.projectKey,
      issueKey: input.event.issueKey,
      eventType: input.event.eventType,
      productIds: [...input.routing.productIds],
      shareScope: "company",
      githubTarget: { ...input.routing.githubTarget },
      state: "accepted",
      createdAt: input.now,
    };

    const job: IntakeJobRecord = {
      jobId: randomUUID(),
      idempotencyKey: `fetch-canonical-issue:${input.sourceEventKey}:1`,
      type: "fetch-canonical-issue",
      sourceEventKey: input.sourceEventKey,
      state: "queued",
      attempts: 0,
      version: 1,
      transportState: "pending",
      createdAt: input.now,
      updatedAt: input.now,
    };

    this.events.set(input.sourceEventKey, record);
    this.jobs.set(job.jobId, job);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "SourceEvent",
      objectId: record.receiptId,
      from: "received",
      to: "accepted",
      actor: "system:intake-api",
      correlationId: input.correlationId,
      createdAt: input.now,
    });

    return { outcome: "created", record, job };
  }

  async getJob(jobId: string): Promise<IntakeJobRecord | null> {
    return this.jobs.get(jobId) ?? null;
  }

  async getSourceEvent(sourceEventKey: string): Promise<SourceEventRecord | null> {
    return this.events.get(sourceEventKey) ?? null;
  }

  async getInquiry(inquiryId: string): Promise<InquiryRecord | null> {
    return this.inquiries.get(inquiryId) ?? null;
  }

  async listInquiries(input: {
    tenantId: string;
    productId?: string;
  }): Promise<InquiryRecord[]> {
    return [...this.inquiries.values()]
      .filter((inquiry) => inquiry.tenantId === input.tenantId)
      .filter((inquiry) =>
        input.productId ? inquiry.productIds.includes(input.productId) : true,
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((inquiry) => ({
        ...inquiry,
        productIds: [...inquiry.productIds],
        labels: inquiry.labels.map((label) => ({ ...label })),
        githubTarget: { ...inquiry.githubTarget },
      }));
  }

  async listJobsByInquiryIds(inquiryIds: string[]): Promise<IntakeJobRecord[]> {
    const idSet = new Set(inquiryIds);
    return [...this.jobs.values()]
      .filter((job) => job.inquiryId !== undefined && idSet.has(job.inquiryId))
      .map((job) => ({ ...job }));
  }

  async retryPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "retried"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  > {
    const job = this.jobs.get(input.jobId);
    if (!job) {
      return { outcome: "not_found" };
    }
    if (job.state !== "poison") {
      return { outcome: "not_poison", job: { ...job } };
    }
    const retried: IntakeJobRecord = {
      ...job,
      state: "queued",
      version: job.version + 1,
      nextAttemptAt: undefined,
      transportState: "pending",
      transportLeaseOwner: undefined,
      transportLeaseUntil: undefined,
      leaseOwner: undefined,
      leaseUntil: undefined,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, retried);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: "poison",
      to: "queued",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "retried", job: { ...retried } };
  }

  async cancelPoisonJob(input: {
    jobId: string;
    actor: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "cancelled"; job: IntakeJobRecord }
    | { outcome: "not_poison"; job: IntakeJobRecord }
    | { outcome: "not_found" }
  > {
    const job = this.jobs.get(input.jobId);
    if (!job) {
      return { outcome: "not_found" };
    }
    if (job.state !== "poison") {
      return { outcome: "not_poison", job: { ...job } };
    }
    const cancelled: IntakeJobRecord = {
      ...job,
      state: "cancelled",
      version: job.version + 1,
      nextAttemptAt: undefined,
      leaseOwner: undefined,
      leaseUntil: undefined,
      transportLeaseOwner: undefined,
      transportLeaseUntil: undefined,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, cancelled);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: "poison",
      to: "cancelled",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "cancelled", job: { ...cancelled } };
  }

  async getExternalLinkByInquiry(inquiryId: string): Promise<ExternalLinkRecord | null> {
    const linkId = this.linkByInquiryId.get(inquiryId);
    return linkId ? (this.links.get(linkId) ?? null) : null;
  }

  async listExternalLinksByInquiryIds(
    inquiryIds: string[],
  ): Promise<Map<string, ExternalLinkRecord>> {
    const links = new Map<string, ExternalLinkRecord>();
    for (const inquiryId of inquiryIds) {
      const link = await this.getExternalLinkByInquiry(inquiryId);
      if (link) {
        links.set(inquiryId, link);
      }
    }
    return links;
  }

  async claimJob(input: {
    jobId: string;
    workerId: string;
    now: string;
    leaseMs: number;
  }): Promise<
    | { outcome: "claimed"; job: IntakeJobRecord }
    | { outcome: "lost"; job: IntakeJobRecord | null }
  > {
    const job = this.jobs.get(input.jobId);
    if (!job) {
      return { outcome: "lost", job: null };
    }

    const leaseActive =
      job.state === "claimed" &&
      job.leaseUntil !== undefined &&
      Date.parse(job.leaseUntil) > Date.parse(input.now);

    if (leaseActive && job.leaseOwner !== input.workerId) {
      return { outcome: "lost", job };
    }

    if (
      job.state === "succeeded" ||
      job.state === "poison" ||
      job.state === "cancelled"
    ) {
      return { outcome: "lost", job };
    }

    if (
      job.state === "retry_wait" &&
      job.nextAttemptAt !== undefined &&
      Date.parse(job.nextAttemptAt) > Date.parse(input.now)
    ) {
      return { outcome: "lost", job };
    }

    const claimed: IntakeJobRecord = {
      ...job,
      state: "claimed",
      version: job.version + 1,
      attempts: job.attempts + 1,
      leaseOwner: input.workerId,
      leaseUntil: new Date(Date.parse(input.now) + input.leaseMs).toISOString(),
      nextAttemptAt: undefined,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, claimed);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: job.state,
      to: "claimed",
      actor: input.workerId,
      correlationId: job.sourceEventKey,
      createdAt: input.now,
    });
    return { outcome: "claimed", job: claimed };
  }

  async resolveInquiryAtomic(input: {
    sourceEvent: SourceEventRecord;
    canonical: CanonicalIssue;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "created"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
    | { outcome: "existing"; inquiry: InquiryRecord; outbox: OutboxEventRecord }
  > {
    const naturalKey = [
      input.canonical.tenantId,
      input.canonical.spaceKey,
      input.canonical.projectKey,
      input.canonical.issueKey,
    ].join(":");

    const existingId = this.inquiryByNaturalKey.get(naturalKey);
    if (existingId) {
      const existing = this.inquiries.get(existingId)!;
      let outbox = this.outbox.find((item) => item.aggregateId === existing.inquiryId);
      if (!outbox) {
        outbox = this.#createOutbox(existing, input.correlationId, input.now);
        this.outbox.push(outbox);
      }
      return { outcome: "existing", inquiry: existing, outbox };
    }

    const inquiry: InquiryRecord = {
      inquiryId: randomUUID(),
      tenantId: input.canonical.tenantId,
      spaceKey: input.canonical.spaceKey,
      projectKey: input.canonical.projectKey,
      issueKey: input.canonical.issueKey,
      naturalKey,
      productIds: [...input.sourceEvent.productIds],
      shareScope: input.sourceEvent.shareScope,
      githubTarget: { ...input.sourceEvent.githubTarget },
      title: input.canonical.title,
      body: input.canonical.body,
      sourceUrl: input.canonical.sourceUrl,
      createdBy: input.canonical.createdBy ?? null,
      sourceCreatedAt: input.canonical.createdAt ?? null,
      classificationStatus: "pending",
      labelConfirmationStatus: "none",
      state: "classification_pending",
      labels: [],
      schemaVersion: "InquiryAccepted.v1",
      createdAt: input.now,
    };

    const outbox = this.#createOutbox(inquiry, input.correlationId, input.now);
    this.inquiries.set(inquiry.inquiryId, inquiry);
    this.inquiryByNaturalKey.set(naturalKey, inquiry.inquiryId);
    this.outbox.push(outbox);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "Inquiry",
      objectId: inquiry.inquiryId,
      from: "intake_pending",
      to: "classification_pending",
      actor: "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });

    this.#enqueueEnsureGithubLinkJob({
      inquiryId: inquiry.inquiryId,
      sourceEventKey: input.sourceEvent.sourceEventKey,
      now: input.now,
    });

    const event = this.events.get(input.sourceEvent.sourceEventKey);
    if (event) {
      this.events.set(event.sourceEventKey, { ...event, state: "processed" });
    }

    return { outcome: "created", inquiry, outbox };
  }

  async importInquiries(
    input: Parameters<IntakeWorkerRepository["importInquiries"]>[0],
  ): Promise<number> {
    let created = 0;
    for (const item of input.inquiries) {
      const { tenantId, spaceKey, projectKey, issueKey } = item;
      const naturalKey = [tenantId, spaceKey, projectKey, issueKey].join(":");
      if (this.inquiryByNaturalKey.has(naturalKey)) continue;
      const inquiry: InquiryRecord = {
        ...structuredClone(item),
        inquiryId: randomUUID(),
        naturalKey,
        shareScope: "company",
        sourceUrl: "",
        createdBy: input.actor,
        sourceCreatedAt: null,
        classificationStatus: "pending",
        labelConfirmationStatus: "none",
        state: "classification_pending",
        labels: [],
        schemaVersion: "InquiryAccepted.v1",
        createdAt: input.now,
      };
      this.inquiries.set(inquiry.inquiryId, inquiry);
      this.inquiryByNaturalKey.set(naturalKey, inquiry.inquiryId);
      created += 1;
    }
    return created;
  }

  async queueClassification(
    input: Parameters<IntakeWorkerRepository["queueClassification"]>[0],
  ): Promise<number> {
    let queued = 0;
    for (const inquiryId of input.inquiryIds) {
      const inquiry = this.inquiries.get(inquiryId);
      if (
        inquiry?.classificationStatus !== "pending" ||
        this.outbox.some((item) => item.aggregateId === inquiryId)
      ) {
        continue;
      }
      this.outbox.push(this.#createOutbox(inquiry, input.correlationId, input.now));
      queued += 1;
    }
    return queued;
  }

  async prepareExternalLinkCreating(input: {
    inquiry: InquiryRecord;
    marker: string;
    correlationId: string;
    now: string;
  }): Promise<
    | { outcome: "prepared"; link: ExternalLinkRecord }
    | { outcome: "already_linked"; link: ExternalLinkRecord }
    | { outcome: "reconciling"; link: ExternalLinkRecord }
  > {
    const existing = await this.getExternalLinkByInquiry(input.inquiry.inquiryId);
    if (existing?.state === "linked") {
      return { outcome: "already_linked", link: existing };
    }
    if (existing?.state === "reconciliation_required" || existing?.state === "creating") {
      return { outcome: "reconciling", link: existing };
    }

    const naturalKey = `github:${input.inquiry.githubTarget.repository}:${input.inquiry.inquiryId}`;
    const link: ExternalLinkRecord = existing
      ? {
          ...existing,
          state: "creating",
          marker: input.marker,
          version: existing.version + 1,
          updatedAt: input.now,
        }
      : {
          linkId: randomUUID(),
          naturalKey,
          inquiryId: input.inquiry.inquiryId,
          provider: "github",
          repository: input.inquiry.githubTarget.repository,
          state: "creating",
          marker: input.marker,
          externalNumber: null,
          externalUrl: null,
          version: 1,
          createdAt: input.now,
          updatedAt: input.now,
        };

    this.links.set(link.linkId, link);
    this.linkByInquiryId.set(input.inquiry.inquiryId, link.linkId);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "ExternalLink",
      objectId: link.linkId,
      from: existing?.state ?? "not_started",
      to: "creating",
      actor: "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "prepared", link };
  }

  async finalizeExternalLink(input: {
    linkId: string;
    version: number;
    externalNumber: number;
    externalUrl: string;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null> {
    const link = this.links.get(input.linkId);
    if (!link || link.version !== input.version) {
      return null;
    }
    const finalized: ExternalLinkRecord = {
      ...link,
      state: "linked",
      externalNumber: input.externalNumber,
      externalUrl: input.externalUrl,
      version: link.version + 1,
      updatedAt: input.now,
    };
    this.links.set(link.linkId, finalized);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "ExternalLink",
      objectId: link.linkId,
      from: link.state,
      to: "linked",
      actor: "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return finalized;
  }

  async markExternalLinkReconciliation(input: {
    linkId: string;
    version: number;
    correlationId: string;
    now: string;
  }): Promise<ExternalLinkRecord | null> {
    const link = this.links.get(input.linkId);
    if (!link || link.version !== input.version) {
      return null;
    }
    const marked: ExternalLinkRecord = {
      ...link,
      state: "reconciliation_required",
      version: link.version + 1,
      updatedAt: input.now,
    };
    this.links.set(link.linkId, marked);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "ExternalLink",
      objectId: link.linkId,
      from: link.state,
      to: "reconciliation_required",
      actor: "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return marked;
  }

  async completeFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
  }): Promise<IntakeJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job || job.version !== input.version) {
      return null;
    }
    const completed: IntakeJobRecord = {
      ...job,
      state: "succeeded",
      version: job.version + 1,
      leaseOwner: undefined,
      leaseUntil: undefined,
      nextAttemptAt: undefined,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, completed);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: job.state,
      to: "succeeded",
      actor: job.leaseOwner ?? "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return completed;
  }

  async failFetchJob(input: {
    jobId: string;
    version: number;
    now: string;
    correlationId: string;
    category: WorkerFailureCategory;
    nextState: "retry_wait" | "poison";
    nextAttemptAt?: string;
  }): Promise<IntakeJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job || job.version !== input.version) {
      return null;
    }
    const failed: IntakeJobRecord = {
      ...job,
      state: input.nextState,
      version: job.version + 1,
      lastErrorCategory: input.category,
      nextAttemptAt:
        input.nextState === "retry_wait" ? input.nextAttemptAt : undefined,
      transportState: input.nextState === "retry_wait" ? "pending" : job.transportState,
      transportLeaseOwner:
        input.nextState === "retry_wait" ? undefined : job.transportLeaseOwner,
      transportLeaseUntil:
        input.nextState === "retry_wait" ? undefined : job.transportLeaseUntil,
      leaseOwner: undefined,
      leaseUntil: undefined,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, failed);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "IntakeJob",
      objectId: job.jobId,
      from: job.state,
      to: input.nextState,
      actor: job.leaseOwner ?? "system:worker",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return failed;
  }

  #enqueueEnsureGithubLinkJob(input: {
    inquiryId: string;
    sourceEventKey: string;
    now: string;
  }): void {
    const idempotencyKey = `ensure-github-link:${input.inquiryId}:1`;
    for (const job of this.jobs.values()) {
      if (job.idempotencyKey === idempotencyKey) {
        return;
      }
    }
    const job: IntakeJobRecord = {
      jobId: randomUUID(),
      idempotencyKey,
      type: "ensure-github-link",
      sourceEventKey: input.sourceEventKey,
      inquiryId: input.inquiryId,
      state: "queued",
      attempts: 0,
      version: 1,
      transportState: "pending",
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, job);
  }

  async listJobsForTransport(input: {
    now: string;
    limit?: number;
  }): Promise<IntakeJobRecord[]> {
    const limit = input.limit ?? 50;
    return [...this.jobs.values()]
      .filter((job) => this.#isTransportClaimable(job, input.now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit);
  }

  async claimJobsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<IntakeJobRecord[]> {
    const limit = input.limit ?? 50;
    const leaseUntil = new Date(Date.parse(input.now) + input.leaseMs).toISOString();
    const strandedCutoffMs = Date.parse(input.now) - 60_000;
    for (const job of this.jobs.values()) {
      if ((job.transportState ?? "pending") !== "delivered") {
        continue;
      }
      if (job.state !== "queued" && job.state !== "retry_wait") {
        continue;
      }
      if (job.attempts !== 0) {
        continue;
      }
      if (Date.parse(job.updatedAt) > strandedCutoffMs) {
        continue;
      }
      this.jobs.set(job.jobId, {
        ...job,
        transportState: "pending",
        transportLeaseOwner: undefined,
        transportLeaseUntil: undefined,
        version: job.version + 1,
        updatedAt: input.now,
      });
    }
    const claimed: IntakeJobRecord[] = [];

    const candidates = [...this.jobs.values()]
      .filter((job) => this.#isTransportClaimable(job, input.now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    for (const job of candidates) {
      if (claimed.length >= limit) {
        break;
      }
      const current = this.jobs.get(job.jobId);
      if (!current || !this.#isTransportClaimable(current, input.now)) {
        continue;
      }
      if (current.version !== job.version) {
        continue;
      }
      const next: IntakeJobRecord = {
        ...current,
        transportLeaseOwner: input.relayId,
        transportLeaseUntil: leaseUntil,
        version: current.version + 1,
        updatedAt: input.now,
      };
      this.jobs.set(job.jobId, next);
      claimed.push(next);
    }

    return claimed;
  }

  async releaseJobTransportLease(input: {
    jobId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<IntakeJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job || job.version !== input.version) {
      return null;
    }
    if (job.transportLeaseOwner !== input.relayId) {
      return null;
    }
    const released: IntakeJobRecord = {
      ...job,
      transportLeaseOwner: undefined,
      transportLeaseUntil: undefined,
      version: job.version + 1,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, released);
    return released;
  }

  async markJobTransportDelivered(input: {
    jobId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<IntakeJobRecord | null> {
    const job = this.jobs.get(input.jobId);
    if (!job || job.version !== input.version) {
      return null;
    }
    if (job.transportState === "delivered") {
      return job;
    }
    if (input.relayId && job.transportLeaseOwner && job.transportLeaseOwner !== input.relayId) {
      return null;
    }
    const delivered: IntakeJobRecord = {
      ...job,
      transportState: "delivered",
      transportLeaseOwner: undefined,
      transportLeaseUntil: undefined,
      version: job.version + 1,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, delivered);
    return delivered;
  }

  #isTransportClaimable(job: IntakeJobRecord, now: string): boolean {
    if ((job.transportState ?? "pending") !== "pending") {
      return false;
    }
    if (job.state !== "queued" && job.state !== "retry_wait") {
      return false;
    }
    const leaseActive =
      job.transportLeaseUntil !== undefined &&
      Date.parse(job.transportLeaseUntil) > Date.parse(now);
    return !leaseActive;
  }

  async claimOutboxEventsForTransport(input: {
    relayId: string;
    now: string;
    leaseMs: number;
    limit?: number;
  }): Promise<OutboxEventRecord[]> {
    const limit = input.limit ?? 50;
    const leaseUntil = new Date(Date.parse(input.now) + input.leaseMs).toISOString();
    const claimed: OutboxEventRecord[] = [];
    const candidates = this.outbox
      .filter((event) => this.#isOutboxClaimable(event, input.now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    for (const event of candidates) {
      if (claimed.length >= limit) {
        break;
      }
      const index = this.outbox.findIndex((item) => item.outboxId === event.outboxId);
      if (index < 0) {
        continue;
      }
      const current = this.outbox[index]!;
      if (!this.#isOutboxClaimable(current, input.now) || current.version !== event.version) {
        continue;
      }
      const next: OutboxEventRecord = {
        ...current,
        leaseOwner: input.relayId,
        leaseUntil,
        version: current.version + 1,
      };
      this.outbox[index] = next;
      claimed.push(next);
    }
    return claimed;
  }

  async releaseOutboxEventLease(input: {
    outboxId: string;
    version: number;
    relayId: string;
    now: string;
  }): Promise<OutboxEventRecord | null> {
    void input.now;
    const index = this.outbox.findIndex((item) => item.outboxId === input.outboxId);
    if (index < 0) {
      return null;
    }
    const current = this.outbox[index]!;
    if (current.version !== input.version || current.leaseOwner !== input.relayId) {
      return null;
    }
    const released: OutboxEventRecord = {
      ...current,
      leaseOwner: undefined,
      leaseUntil: undefined,
      version: current.version + 1,
    };
    this.outbox[index] = released;
    return released;
  }

  async markOutboxEventDelivered(input: {
    outboxId: string;
    version: number;
    now: string;
    relayId?: string;
  }): Promise<OutboxEventRecord | null> {
    void input.now;
    const index = this.outbox.findIndex((item) => item.outboxId === input.outboxId);
    if (index < 0) {
      return null;
    }
    const current = this.outbox[index]!;
    if (current.version !== input.version) {
      return null;
    }
    if (current.state === "delivered") {
      return current;
    }
    if (input.relayId && current.leaseOwner && current.leaseOwner !== input.relayId) {
      return null;
    }
    const delivered: OutboxEventRecord = {
      ...current,
      state: "delivered",
      leaseOwner: undefined,
      leaseUntil: undefined,
      version: current.version + 1,
    };
    this.outbox[index] = delivered;
    return delivered;
  }

  async applyInquiryClassification(input: {
    inquiryId: string;
    labels: InquiryLabelAssignment[];
    classificationStatus: "classified" | "failed";
    correlationId: string;
    now: string;
    force?: boolean;
    /** Apply only if the inquiry is unchanged since it was read. */
    expectedUpdatedAt?: string;
  }): Promise<
    | { outcome: "applied"; inquiry: InquiryRecord }
    | { outcome: "already_classified"; inquiry: InquiryRecord }
    | { outcome: "conflict"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  > {
    const current = this.inquiries.get(input.inquiryId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (!input.force && current.classificationStatus === "classified") {
      return { outcome: "already_classified", inquiry: current };
    }
    if (
      input.expectedUpdatedAt &&
      current.updatedAt !== input.expectedUpdatedAt
    ) {
      return { outcome: "conflict", inquiry: current };
    }

    const nextState =
      input.classificationStatus === "classified"
        ? "classified"
        : "classification_failed";
    const updated: InquiryRecord = {
      ...current,
      labels: input.labels.map((label) => ({ ...label })),
      classificationStatus: input.classificationStatus,
      labelConfirmationStatus:
        input.classificationStatus === "classified" ? "proposed" : "none",
      state: nextState,
      updatedAt: input.now,
    };
    this.inquiries.set(updated.inquiryId, updated);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "Inquiry",
      objectId: updated.inquiryId,
      from: current.state,
      to: nextState,
      actor: input.force ? "system:reclassify" : "system:classify",
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "applied", inquiry: updated };
  }

  async confirmInquiryLabels(input: {
    inquiryId: string;
    actor: string;
    labels?: InquiryLabelAssignment[];
    correlationId: string;
    now: string;
  }): Promise<
    | {
        outcome: "confirmed";
        inquiry: InquiryRecord;
        proposed: InquiryLabelAssignment[];
      }
    | { outcome: "already_confirmed"; inquiry: InquiryRecord }
    | { outcome: "not_proposed"; inquiry: InquiryRecord }
    | { outcome: "not_found" }
  > {
    const current = this.inquiries.get(input.inquiryId);
    if (!current) {
      return { outcome: "not_found" };
    }
    if (current.labelConfirmationStatus === "confirmed") {
      return { outcome: "already_confirmed", inquiry: current };
    }
    if (current.labelConfirmationStatus !== "proposed") {
      return { outcome: "not_proposed", inquiry: current };
    }

    const labels = (input.labels ?? current.labels).map((label) => ({ ...label }));
    const updated: InquiryRecord = {
      ...current,
      labels,
      labelConfirmationStatus: "confirmed",
      state: "labels_confirmed",
      updatedAt: input.now,
    };
    this.inquiries.set(updated.inquiryId, updated);
    this.transitions.push({
      transitionId: randomUUID(),
      objectType: "Inquiry",
      objectId: updated.inquiryId,
      from: current.state,
      to: "labels_confirmed",
      actor: input.actor,
      correlationId: input.correlationId,
      createdAt: input.now,
    });
    return { outcome: "confirmed", inquiry: updated, proposed: current.labels };
  }

  #isOutboxClaimable(event: OutboxEventRecord, now: string): boolean {
    if (event.state !== "pending") {
      return false;
    }
    const leaseActive =
      event.leaseUntil !== undefined && Date.parse(event.leaseUntil) > Date.parse(now);
    return !leaseActive;
  }

  #createOutbox(
    inquiry: InquiryRecord,
    correlationId: string,
    now: string,
  ): OutboxEventRecord {
    return {
      outboxId: randomUUID(),
      eventType: "InquiryAccepted.v1",
      aggregateId: inquiry.inquiryId,
      state: "pending",
      version: 1,
      createdAt: now,
      payload: {
        schemaVersion: "InquiryAccepted.v1",
        eventId: randomUUID(),
        occurredAt: now,
        correlationId,
        inquiryId: inquiry.inquiryId,
        tenantId: inquiry.tenantId,
        productIds: [...inquiry.productIds],
        shareScope: inquiry.shareScope,
        source: {
          type: "backlog",
          spaceKey: inquiry.spaceKey,
          projectKey: inquiry.projectKey,
          issueKey: inquiry.issueKey,
          sourceUrl: inquiry.sourceUrl,
        },
        github: {
          target: { ...inquiry.githubTarget },
        },
        title: inquiry.title,
        body: inquiry.body,
        createdAt: inquiry.sourceCreatedAt,
        createdBy: inquiry.createdBy,
        classificationStatus: "pending",
      },
    };
  }
}
