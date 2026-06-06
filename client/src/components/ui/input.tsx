import * as React from "react"
import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-11 w-full rounded-xl border border-border bg-secondary/40 px-4 py-2 text-sm text-foreground",
          "placeholder:text-muted-foreground/50",
          "transition-all duration-300 ease-out",
          "hover:border-border/80 hover:bg-secondary/60",
          "focus:border-[#0071e3]/40 focus:bg-background focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "file:border-0 file:bg-transparent file:text-sm file:font-medium",
          className,
        )}
        ref={ref}
        {...props}
      />
    )
  },
)
Input.displayName = "Input"

export { Input }
