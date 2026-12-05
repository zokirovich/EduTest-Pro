import { Skeleton } from "@/components/ui/skeleton";

/** Teacher bo'limidagi sahifalar yuklanayotganda (server ma'lumot olayotganda) ko'rsatiladi. */
export default function TeacherLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Yuklanmoqda">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-[86px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-80 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
