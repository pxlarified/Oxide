#import <QuartzCore/QuartzCore.h>

static NSColor *rgb(unsigned color) {
    return [NSColor colorWithSRGBRed:((color >> 16) & 255) / 255.0
                              green:((color >> 8) & 255) / 255.0 blue:(color & 255) / 255.0 alpha:1];
}

static BOOL reduceMotion(void) {
    return NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
}

@interface FirebirdSwitch : NSButton
@property CALayer *track;
@property CALayer *thumb;
@property BOOL displayedOn;
@end
@implementation FirebirdSwitch
- (BOOL)wantsUpdateLayer { return YES; }

// Phoenix mana-gpui switch.rs, build 101686. Travel and shape use separate timelines.
- (void)animateThumb:(NSString *)key times:(NSArray *)times values:(NSArray *)values {
    CAKeyframeAnimation *animation = [CAKeyframeAnimation animationWithKeyPath:key];
    animation.keyTimes = times;
    animation.values = values;
    animation.duration = .3;
    [self.thumb addAnimation:animation forKey:key];
}

- (void)moveThumb:(BOOL)on {
    CALayer *start = self.thumb.presentationLayer ?: self.thumb;
    CGFloat direction = on ? 1 : -1;
    CGFloat left = on ? 12 : 36;
    CGFloat right = on ? 36 : 12;
    // The thumb stays centered vertically as it stretches across the track.
    NSArray *shape = @[@0, @.3, @.5, @.8, @.9, @1];
    [self animateThumb:@"bounds" times:shape values:@[
        [NSValue valueWithRect:start.bounds],
        [NSValue valueWithRect:NSMakeRect(0, 0, 19, 19)],
        [NSValue valueWithRect:NSMakeRect(0, 0, 22, 10)],
        [NSValue valueWithRect:NSMakeRect(0, 0, 19, 19)],
        [NSValue valueWithRect:NSMakeRect(0, 0, 19, 19)],
        [NSValue valueWithRect:NSMakeRect(0, 0, 16, 16)]]];
    [self animateThumb:@"cornerRadius" times:shape values:@[@(start.cornerRadius), @9.5, @5, @9.5, @9.5, @8]];
    [self animateThumb:@"position.x" times:@[@0, @.1, @.4, @.6, @.9, @1]
                values:@[@(start.position.x), @(left), @(left + direction), @(right - direction), @(right), @(right)]];
}

- (void)updateLayer {
    BOOL on = self.state == NSControlStateValueOn;
    BOOL animate = self.track && !reduceMotion();
    [CATransaction begin];
    [CATransaction setDisableActions:!animate];
    [CATransaction setAnimationDuration:.2];
    if (!self.track) {
        self.track = [CALayer layer];
        self.track.cornerRadius = 12;
        self.track.borderWidth = 1;
        [self.layer addSublayer:self.track];
        self.thumb = [CALayer layer];
        self.thumb.backgroundColor = NSColor.whiteColor.CGColor;
        [self.track addSublayer:self.thumb];
    }
    self.track.frame = NSInsetRect(self.bounds, 2, 2);
    self.track.opacity = self.enabled ? 1 : .45;
    self.track.backgroundColor = rgb(on ? 0x5865f2 : 0x2d2e33).CGColor;
    self.track.borderColor = rgb(on ? 0x6370fa : 0x45464c).CGColor;
    if (animate && on != self.displayedOn) {
        [self moveThumb:on];
        [CATransaction setDisableActions:YES];
    } else if (!animate || self.highlighted) {
        [self.thumb removeAllAnimations];
    }
    self.displayedOn = on;
    CGFloat diameter = self.highlighted ? 19 : 16;
    self.thumb.bounds = NSMakeRect(0, 0, diameter, diameter);
    self.thumb.position = NSMakePoint(on ? 36 : 12, 12);
    self.thumb.cornerRadius = diameter / 2;
    [CATransaction commit];
}

- (void)resetCursorRects {
    if (self.enabled) [self addCursorRect:self.bounds cursor:NSCursor.pointingHandCursor];
}

- (void)setEnabled:(BOOL)enabled {
    [super setEnabled:enabled];
    [self.window invalidateCursorRectsForView:self];
}
@end

@interface FirebirdCanvas : NSView
@end
@implementation FirebirdCanvas
- (BOOL)isFlipped { return YES; }
@end

@interface FirebirdPage : FirebirdCanvas
@property BOOL closing;
@property NSScrollView *scroll;
@property FirebirdCanvas *body;
@property NSMutableArray<NSControl *> *controls;
@property NSString *failure;
@end

@implementation FirebirdPage
- (BOOL)acceptsFirstResponder { return YES; }

- (void)transitionVisible:(BOOL)visible {
    self.closing = !visible;
    if (reduceMotion()) {
        if (!visible) [self removeFromSuperview];
        return;
    }
    [self layoutSubtreeIfNeeded];
    CABasicAnimation *slide = [CABasicAnimation animationWithKeyPath:@"transform.translation.y"];
    slide.fromValue = visible ? @(-12) : @0;
    slide.toValue = visible ? @0 : @(-12);
    slide.duration = .2;
    slide.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseOut];
    [self.body.layer addAnimation:slide forKey:@"pageSlide"];
    if (visible) self.alphaValue = 0;
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = slide.duration;
        context.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseOut];
        self.animator.alphaValue = visible ? 1 : 0;
    } completionHandler:^{
        if (!visible) [self removeFromSuperview];
    }];
}

- (void)change:(NSControl *)control {
    if ([control isKindOfClass:NSPopUpButton.class]) {
        [preferences setObject:((NSPopUpButton *)control).titleOfSelectedItem forKey:control.identifier];
        return;
    }
    BOOL on = ((NSButton *)control).state == NSControlStateValueOn;
    [preferences setBool:on forKey:control.identifier];
    NSString *prefix = [control.identifier stringByAppendingString:@"."];
    for (NSControl *child in self.controls)
        if ([child.identifier hasPrefix:prefix]) child.enabled = on;
}

- (void)addControl:(NSDictionary *)mod key:(NSString *)key {
    NSDictionary *option = key ? mod[@"settings"][key] : nil;
    NSControl *control;
    if (option[@"choices"]) {
        NSPopUpButton *popup = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];
        [popup addItemsWithTitles:option[@"choices"]];
        [popup selectItemWithTitle:valueFor(mod, key)];
        [popup sizeToFit];
        control = popup;
    } else {
        FirebirdSwitch *button = [[FirebirdSwitch alloc] initWithFrame:NSMakeRect(0, 0, 52, 28)];
        button.wantsLayer = YES;
        [button setButtonType:NSButtonTypePushOnPushOff];
        button.title = @"";
        button.bordered = NO;
        button.state = [valueFor(mod, key) boolValue];
        control = button;
    }
    control.accessibilityLabel = option ? option[@"label"] : mod[@"name"];
    control.identifier = key ? [mod[@"id"] stringByAppendingFormat:@".%@", key] : mod[@"id"];
    control.target = self;
    control.action = @selector(change:);
    control.enabled = !key || [valueFor(mod, nil) boolValue];
    [self.controls addObject:control];
    [self.body addSubview:control];
}

- (instancetype)initWithFrame:(NSRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    self.wantsLayer = YES;
    self.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    self.scroll = [[NSScrollView alloc] initWithFrame:NSZeroRect];
    self.scroll.wantsLayer = YES;
    self.scroll.hasVerticalScroller = YES;
    self.scroll.autohidesScrollers = YES;
    self.scroll.drawsBackground = NO;
    self.body = [FirebirdCanvas new];
    self.body.wantsLayer = YES;
    self.scroll.documentView = self.body;
    [self addSubview:self.scroll];
    self.controls = [NSMutableArray array];
    for (NSDictionary *mod in mods) {
        [self addControl:mod key:nil];
        for (NSString *key in [[mod[@"settings"] allKeys] sortedArrayUsingSelector:@selector(compare:)])
            [self addControl:mod key:key];
    }
    return self;
}

// Leave Phoenix's own close button visible and clickable.
- (NSView *)hitTest:(NSPoint)point {
    if (self.closing) return nil;
    NSPoint local = [self convertPoint:point fromView:self.superview];
    if (local.y < 48 && local.x > NSWidth(self.bounds) - 48) return nil;
    return [super hitTest:point];
}

- (void)drawRect:(NSRect)dirty {
    NSRect bounds = self.bounds;
    [rgb(0x35363c) setFill];
    NSRectFill(NSMakeRect(0, 0, bounds.size.width - 48, 48));
    NSBezierPath *body = [NSBezierPath bezierPathWithRoundedRect:
        NSMakeRect(0, 48, bounds.size.width, bounds.size.height - 48) xRadius:12 yRadius:12];
    [body fill];
    NSRectFill(NSMakeRect(0, 48, bounds.size.width, 16));
    NSRectFill(NSMakeRect(0, 48, 16, bounds.size.height - 48));
    [rgb(0x3c3d43) setFill];
    NSRectFill(NSMakeRect(0, 48, bounds.size.width, 1));
    [@"Mods" drawAtPoint:NSMakePoint(16, 14) withAttributes:@{
        NSFontAttributeName: [NSFont fontWithName:@"gg sans Semibold" size:16] ?:
            [NSFont systemFontOfSize:16 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: rgb(0xf2f3f5)
    }];
}

- (CGFloat)label:(NSString *)title x:(CGFloat)x y:(CGFloat)y width:(CGFloat)width size:(CGFloat)size {
    NSTextField *label = [NSTextField wrappingLabelWithString:title];
    NSString *face = size > 18 ? @"gg sans Semibold" : size > 14 ? @"gg sans Medium" : @"gg sans Normal";
    NSFontWeight weight = size > 18 ? NSFontWeightSemibold : size > 14 ? NSFontWeightMedium : NSFontWeightRegular;
    label.font = [NSFont fontWithName:face size:size] ?: [NSFont systemFontOfSize:size weight:weight];
    label.textColor = rgb(size > 14 ? 0xf2f3f5 : 0xc8c9ce);
    label.preferredMaxLayoutWidth = width;
    CGFloat height = ceil([label.cell cellSizeForBounds:NSMakeRect(0, 0, width, 10000)].height);
    label.frame = NSMakeRect(x, y, width, height);
    [self.body addSubview:label];
    return y + height;
}

- (void)layout {
    [super layout];
    CGFloat width = NSWidth(self.bounds);
    self.scroll.frame = NSMakeRect(0, 49, width, NSHeight(self.bounds) - 49);
    for (NSView *child in self.body.subviews)
        if (![child isKindOfClass:NSControl.class] || ![self.controls containsObject:(NSControl *)child]) [child removeFromSuperview];
    CGFloat w = MIN(696, width - 48), x = floor((width - w) / 2);
    CGFloat y = [self label:@"Firebird" x:x y:66 width:w size:24] + 30;
    if (self.failure) y = [self label:self.failure x:x y:y width:w size:14] + 16;
    NSUInteger index = 0;
    for (NSDictionary *mod in mods) {
        NSControl *master = self.controls[index++];
        [master setFrameOrigin:NSMakePoint(x + w - 50, y - 1)];
        y = [self label:mod[@"name"] x:x y:y width:w - 68 size:16] + 5;
        if ([mod[@"description"] length])
            y = [self label:mod[@"description"] x:x y:y width:w - 68 size:14];
        y += 14;
        for (NSUInteger i = 0; i < [mod[@"settings"] count]; i++) {
            NSControl *option = self.controls[index++];
            CGFloat padding = [option isKindOfClass:FirebirdSwitch.class] ? 2 : 0;
            CGFloat cw = NSWidth(option.frame);
            [option setFrameOrigin:NSMakePoint(x + w - cw + padding, y + 17 - padding)];
            CGFloat bottom = [self label:option.accessibilityLabel x:x y:y + 19
                                    width:w - cw - 20 size:16];
            y = MAX(y + 58, bottom + 19);
        }
        y += 24;
        NSView *divider = [[NSView alloc] initWithFrame:NSMakeRect(x, y, w, 1)];
        divider.wantsLayer = YES;
        divider.layer.backgroundColor = rgb(0x404147).CGColor;
        [self.body addSubview:divider positioned:NSWindowBelow relativeTo:nil];
        y += 32;
    }
#ifdef FIREBIRD_VERSION
    y = [self label:@"Firebird v" FIREBIRD_VERSION @"  Quit and reopen Discord for changes to take effect." x:x y:y width:w size:14] + 40;
#else
    y = [self label:@"Quit and reopen Discord for changes to take effect." x:x y:y width:w size:14] + 40;
#endif
    [self.body setFrameSize:NSMakeSize(width, y + 16)];
}
@end
