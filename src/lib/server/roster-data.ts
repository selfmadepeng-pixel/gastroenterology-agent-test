export interface RosterStudent {
  username: string;
  name: string;
  major: string;
  className: string;
}

// 私有仓库测试版不包含真实学生资料。
export const ROSTER: RosterStudent[] = [];
