/**
 * 콘텐츠 편성에 쓰는 자료 모양.
 *
 * 주제 하나가 중심이고, 채널은 거기에 달립니다. 블로그 글이 중심이 되면
 * 같은 재료를 칼럼·인스타그램·스레드에 다시 쓸 때마다 새 글로 세게 되고,
 * 무엇이 어디서 나왔는지 이어 볼 수 없습니다.
 */

export type PlanChannel =
  | "naver_consulting"
  | "naver_design"
  | "homepage"
  | "instagram"
  | "threads";

export type BlogChannel = Extract<PlanChannel, "naver_consulting" | "naver_design">;

/** 한 주제를 중심 채널 말고 어디에 다시 쓸지. */
export type ReuseChannel = Exclude<PlanChannel, BlogChannel>;

export type SimilarPost = { title: string; date: string; views: number | null };

export type PlanTopic = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  channel: BlogChannel;
  category: string;
  /** 포트폴리오처럼 검색어로 고르지 않는 자리는 비웁니다. */
  keyword: string | null;
  monthlySearch: number | null;
  title: string;
  reason: string;
  /** 사람이 보내 줄 것. 없어도 글은 나갑니다. */
  materials: string[];
  reuse: ReuseChannel[];
  similarPost: SimilarPost | null;
};

export type EditableTopicFields = Pick<
  PlanTopic,
  "date" | "category" | "keyword" | "monthlySearch" | "title" | "reuse"
>;

/**
 * 소식지에서 넘어온 제도 변화.
 *
 * 확인 정도를 꼭 같이 둡니다. 보도만 나온 것을 확정처럼 쓰면 글을 읽고
 * 신청을 포기하거나 엉뚱한 사업을 준비하는 사람이 생깁니다.
 */
export type PolicyChange = {
  id: string;
  title: string;
  status: "confirmed" | "reported" | "unknown";
  detail: string;
  /** 글에 어떻게 쓸지. */
  writing: string;
  /** 이 변화를 다룰 글. 없으면 알려 주기만 합니다. */
  suggestion?: { keyword: string; title: string; reason: string };
};

export type PlannerKeyword = {
  channel: BlogChannel;
  category: string;
  keyword: string;
  monthlySearch: number;
  /** 같은 글이 되기 쉬운 말의 묶음. 묶음 이름은 먼저 쓸 검색어입니다. 없으면 혼자입니다. */
  topic?: string | null;
};

export type ProposalKind = "task" | "topic" | "style";

export type Proposal = {
  id: string;
  kind: ProposalKind;
  title: string;
  reason: string;
  evidence: string[];
  /** 주제를 바꾸는 제안일 때만 있습니다. */
  topicChange?: { topicId: string; next: Partial<EditableTopicFields> & { reason?: string; materials?: string[] } };
  /** 글쓰기 방식을 바꾸는 제안일 때만 있습니다. */
  styleChange?: { before: string; after: string };
};

/** 직원이 고르고, 대표가 최종 승인합니다. */
export type BoardStage = "staff" | "owner" | "approved";

export type WeeklyBoard = {
  /** 그 주 월요일. YYYY-MM-DD */
  weekStart: string;
  /** 이 제안이 고치는 편성의 달. YYYY-MM */
  month: string;
  headline: string;
  policyChanges: PolicyChange[];
  stage: BoardStage;
  proposals: Proposal[];
  /** 직원이 고른 제안. */
  pickedIds: string[];
  /** 대표가 승인한 제안. 언제나 pickedIds 안에 있습니다. */
  approvedIds: string[];
  opinion: string;
  /** 대표가 돌려보내며 남긴 말. */
  ownerNote: string;
};

export type PlanStage = "staff" | "owner";

export type MonthlyPlan = {
  /** YYYY-MM */
  month: string;
  /** 화면에서 고치는 중인 편성. */
  draft: PlanTopic[];
  /** 대표가 승인한 편성. 글은 언제나 이쪽만 보고 씁니다. */
  approved: PlanTopic[];
  stage: PlanStage;
  ownerNote: string;
};
