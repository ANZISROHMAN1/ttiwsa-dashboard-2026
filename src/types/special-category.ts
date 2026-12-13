export interface SpecialCategoryMonthlyBreakdown {
  month: string;
  points: number;
  score: number | null;
  achievement: number | null;
  bonus: number | null;
  bonusDetail?: {
    sitePremium?: number;
    bonusScore?: number;
  } | null;
}

export interface SpecialCategoryLeaderboardItem {
  rank: number;
  regional: string;
  displayName: string;
  area_tif: string;
  totalPoints: number;
  totalScore: number | null;
  monthlyBreakdown: SpecialCategoryMonthlyBreakdown[];
}

export interface SpecialCategoryDataSection {
  kpiName: string;
  skippedMonths: string[];
  countedMonths: number;
  totalParticipants: number;
  leaderboard: SpecialCategoryLeaderboardItem[];
}

export interface SpecialCategoryData {
  from: string;
  to: string;
  months: string[];
  week: string;
  datin: SpecialCategoryDataSection;
  premiumSite: SpecialCategoryDataSection;
}

