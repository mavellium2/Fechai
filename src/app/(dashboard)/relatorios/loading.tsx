import { ReportSkeleton } from "./ReportSkeleton";

export default function Loading() {
  return <div className="w-full space-y-5">
    <h1 className="font-display text-2xl font-semibold">Relatórios</h1>
    <ReportSkeleton />
  </div>;
}
