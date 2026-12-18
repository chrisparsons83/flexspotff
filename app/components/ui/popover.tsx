import { OVERLAY } from './styles';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as React from 'react';
import { cn } from '~/utils';

/**
 * Opens on a click, so it works on a phone. For content the trigger owns,
 * like a picker, or what a short label stands for (`useHoverPopover`); never
 * for a sentence the reader needs, which belongs on the page.
 */
const Popover = PopoverPrimitive.Root;

const PopoverTrigger = PopoverPrimitive.Trigger;

const PopoverAnchor = PopoverPrimitive.Anchor;

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'start', sideOffset = 4, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn('z-50 w-72 p-4 outline-none', OVERLAY, className)}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

/**
 * Opens a popover on a hover with a mouse as well as on a tap, since a hover
 * alone never reaches a phone. Spread `hover` on the trigger and the content,
 * so moving from one to the other keeps it open.
 */
function useHoverPopover() {
  const [open, setOpen] = React.useState(false);
  const to = (next: boolean) => (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse') setOpen(next);
  };
  return {
    open,
    onOpenChange: setOpen,
    hover: { onPointerEnter: to(true), onPointerLeave: to(false) },
  };
}

export {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverAnchor,
  useHoverPopover,
};
