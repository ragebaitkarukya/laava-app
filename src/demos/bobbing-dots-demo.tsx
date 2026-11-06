import { BobbingDots } from "@/components/ui/bobbing-dots";

export default function BobbingDotsDemo() {
  return (
    <div className="flex min-h-[240px] w-full items-center justify-center bg-background text-foreground">
      <BobbingDots className="w-16 text-black" />
    </div>
  );
}
