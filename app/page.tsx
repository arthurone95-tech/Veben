import { Button } from "@/components/ui/button";
import { APP_DESCRIPTION, APP_NAME_DISPLAY } from "@/config/constants";

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="text-center">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">
          {APP_NAME_DISPLAY}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          {APP_DESCRIPTION}
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button nativeButton={false} render={<a href="/signup" />}>
            Get started
          </Button>
          <Button variant="outline" nativeButton={false} render={<a href="/login" />}>
            Sign in
          </Button>
        </div>
      </div>
    </main>
  );
}