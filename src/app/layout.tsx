import type { Metadata } from 'next';
import { Inspector } from 'react-dev-inspector';
import { BRAND_FULL, BRAND_NAME_EN, BRAND_NAME_ZH } from '@/lib/brand';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: `${BRAND_NAME_ZH} | ${BRAND_NAME_EN}`,
    template: `%s | ${BRAND_NAME_ZH}`,
  },
  description:
    `${BRAND_FULL}：面向《消化病学》的虚拟病人临床模拟，学生端完成问诊、查体、检查、诊断、治疗、告知与复盘全流程；教师端管理病例版本、评分量表与课堂监控。仅用于教学模拟，不用于真实诊疗。`,
  keywords: [BRAND_NAME_ZH, BRAND_NAME_EN, '虚拟病人', 'AOSC', '急性梗阻性化脓性胆管炎', '临床模拟', '医学教育', '消化病学'],
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isDev = process.env.COZE_PROJECT_ENV === 'DEV';

  return (
    <html lang="zh-CN">
      <body className={`antialiased`}>
        {isDev && <Inspector />}
        {children}
      </body>
    </html>
  );
}
