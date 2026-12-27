// 平台相关能力收敛（Windows / macOS / Linux X11 & Wayland）：
//   - 透明无边框置顶浮窗、非抢焦显隐、点击穿透、全局光标/鼠标按键检测；
//   - 工作区（扣除任务栏 / macOS 菜单栏 / Linux _NET_WORKAREA）；
//   - 单实例互斥锁与已有实例前置；
//   - 统一能力矩阵 PlatformCapabilities，上报给 /api/display 做诚实展示与降级。
use tao::window::Window;

/// 当前运行的显示服务类型（用于跨平台能力收敛与诚实自报）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DisplayServer {
    Win32,
    Cocoa,
    LinuxX11,
    LinuxWayland,
    Unknown,
}

impl DisplayServer {
    pub fn as_str(&self) -> &'static str {
        match self {
            DisplayServer::Win32 => "win32",
            DisplayServer::Cocoa => "cocoa",
            DisplayServer::LinuxX11 => "x11",
            DisplayServer::LinuxWayland => "wayland",
            DisplayServer::Unknown => "unknown",
        }
    }
}

/// 纯函数：根据 OS 与环境变量识别显示服务（Wayland 优先于 XWayland 的 DISPLAY）。
pub fn detect_display_server_from_env(
    os: &str,
    xdg_session_type: Option<&str>,
    wayland_display: Option<&str>,
    x11_display: Option<&str>,
) -> DisplayServer {
    match os {
        "windows" => DisplayServer::Win32,
        "macos" => DisplayServer::Cocoa,
        "linux" => {
            let sess = xdg_session_type
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase();
            let has_wayland = wayland_display.is_some_and(|v| !v.trim().is_empty());
            let has_x11 = x11_display.is_some_and(|v| !v.trim().is_empty());
            if sess == "wayland" || has_wayland {
                DisplayServer::LinuxWayland
            } else if sess == "x11" || has_x11 {
                DisplayServer::LinuxX11
            } else {
                DisplayServer::Unknown
            }
        }
        _ => DisplayServer::Unknown,
    }
}

pub fn display_server() -> DisplayServer {
    let xdg = std::env::var("XDG_SESSION_TYPE").ok();
    let wl = std::env::var("WAYLAND_DISPLAY").ok();
    let x11 = std::env::var("DISPLAY").ok();
    detect_display_server_from_env(
        std::env::consts::OS,
        xdg.as_deref(),
        wl.as_deref(),
        x11.as_deref(),
    )
}

/// 解析 `xprop -root _NET_WORKAREA` 输出（返回首个桌面工作区 `(x, y, w, h)`）。
pub fn parse_xprop_net_workarea(stdout: &str) -> Option<(i32, i32, u32, u32)> {
    let (_, rhs) = stdout.split_once('=')?;
    let nums: Vec<i32> = rhs
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse::<i32>().ok())
        .collect();
    if nums.len() < 4 {
        return None;
    }
    let (x, y, w, h) = (nums[0], nums[1], nums[2], nums[3]);
    if w <= 0 || h <= 0 {
        return None;
    }
    Some((x, y, w as u32, h as u32))
}

/// 将全局 `_NET_WORKAREA` 裁剪到目标显示器矩形内，避免多屏场景下越界。
pub fn intersect_workarea(
    monitor: (i32, i32, u32, u32),
    workarea: (i32, i32, u32, u32),
) -> Option<(i32, i32, u32, u32)> {
    let (mx, my, mw, mh) = monitor;
    let (wx, wy, ww, wh) = workarea;
    let left = mx.max(wx);
    let top = my.max(wy);
    let right = (mx + mw as i32).min(wx + ww as i32);
    let bottom = (my + mh as i32).min(wy + wh as i32);
    if right <= left || bottom <= top {
        return None;
    }
    Some((left, top, (right - left) as u32, (bottom - top) as u32))
}

/// 跨平台原生外壳能力自报矩阵（通过 `/api/display` 上报给设置页与 Doctor 体检）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlatformCapabilities {
    pub platform: &'static str,
    pub display_server: &'static str,
    pub tray: bool,
    pub click_through: bool,
    pub global_hotkeys: bool,
    pub work_area: bool,
    pub focus_existing: bool,
    pub cursor_tracking: bool,
    pub hide_degrades_to_exit: bool,
    pub notes: &'static str,
}

impl PlatformCapabilities {
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "platform": self.platform,
            "displayServer": self.display_server,
            "tray": self.tray,
            "clickThrough": self.click_through,
            "globalHotkeys": self.global_hotkeys,
            "workArea": self.work_area,
            "focusExisting": self.focus_existing,
            "cursorTracking": self.cursor_tracking,
            "hideDegradesToExit": self.hide_degrades_to_exit,
            "notes": self.notes,
        })
    }
}

pub fn capabilities(has_tray: bool, hotkeys_supported: bool) -> PlatformCapabilities {
    let ds = display_server();
    #[cfg(windows)]
    {
        PlatformCapabilities {
            platform: "windows",
            display_server: ds.as_str(),
            tray: has_tray,
            click_through: true,
            global_hotkeys: hotkeys_supported,
            work_area: true,
            focus_existing: true,
            cursor_tracking: true,
            hide_degrades_to_exit: !has_tray && !hotkeys_supported,
            notes: "Win32 原生完整支持（WS_POPUP 无边框、DWM、系统托盘、点击穿透、全局热键与全屏检测）",
        }
    }
    #[cfg(target_os = "macos")]
    {
        PlatformCapabilities {
            platform: "macos",
            display_server: ds.as_str(),
            tray: has_tray,
            click_through: true,
            global_hotkeys: hotkeys_supported,
            work_area: true,
            focus_existing: true,
            cursor_tracking: true,
            hide_degrades_to_exit: !has_tray && !hotkeys_supported,
            notes: "macOS Cocoa 全空间置顶浮窗、非抢焦显隐、NSWindow 点击穿透、CoreGraphics 光标与热键轮询（热键需授予系统输入监控权限）",
        }
    }
    #[cfg(target_os = "linux")]
    {
        let x11_ok = ds == DisplayServer::LinuxX11 && linux_x11::is_available();
        PlatformCapabilities {
            platform: "linux",
            display_server: ds.as_str(),
            tray: has_tray,
            click_through: false,
            global_hotkeys: hotkeys_supported,
            work_area: x11_ok,
            focus_existing: x11_ok,
            cursor_tracking: x11_ok,
            hide_degrades_to_exit: !has_tray && !hotkeys_supported,
            notes: if x11_ok {
                "Linux X11 已启用 libX11 动态光标/按键/全局热键与 _NET_WORKAREA 工作区；无系统托盘依赖，点击穿透在 X11/GTK 暂降级为不可用"
            } else {
                "Linux Wayland 安全模型限制后台全局按键、指针读取与整窗穿透；无托盘时按 Esc 隐藏将自动安全退出以避免锁死"
            },
        }
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        PlatformCapabilities {
            platform: std::env::consts::OS,
            display_server: ds.as_str(),
            tray: has_tray,
            click_through: false,
            global_hotkeys: hotkeys_supported,
            work_area: false,
            focus_existing: false,
            cursor_tracking: false,
            hide_degrades_to_exit: !has_tray && !hotkeys_supported,
            notes: "通用 Unix 降级模式",
        }
    }
}

#[cfg(windows)]
mod win_chrome {
    use tao::platform::windows::WindowExtWindows;
    use tao::window::Window;

    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn ShowWindow(hwnd: isize, cmd_show: i32) -> i32;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        fn GetClientRect(hwnd: isize, rect: *mut Rect) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            attr: u32,
            value: *const core::ffi::c_void,
            size: u32,
        ) -> i32;
    }

    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;

    const WS_CAPTION: u32 = 0x00C0_0000;
    const WS_THICKFRAME: u32 = 0x0004_0000;
    const WS_MINIMIZEBOX: u32 = 0x0002_0000;
    const WS_MAXIMIZEBOX: u32 = 0x0001_0000;
    const WS_SYSMENU: u32 = 0x0008_0000;
    const WS_BORDER: u32 = 0x0080_0000;
    const WS_DLGFRAME: u32 = 0x0040_0000;
    const WS_POPUP: u32 = 0x8000_0000;
    const WS_CLIPSIBLINGS: u32 = 0x0400_0000;
    const WS_CLIPCHILDREN: u32 = 0x0200_0000;

    const FORBIDDEN_STYLE: u32 = WS_CAPTION
        | WS_THICKFRAME
        | WS_MINIMIZEBOX
        | WS_MAXIMIZEBOX
        | WS_SYSMENU
        | WS_BORDER
        | WS_DLGFRAME;

    const WS_EX_WINDOWEDGE: u32 = 0x0000_0100;
    const WS_EX_CLIENTEDGE: u32 = 0x0000_0200;
    const WS_EX_DLGMODALFRAME: u32 = 0x0000_0001;
    const WS_EX_STATICEDGE: u32 = 0x0002_0000;
    const WS_EX_APPWINDOW: u32 = 0x0004_0000;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_NOREDIRECTIONBITMAP: u32 = 0x0020_0000;

    const FORBIDDEN_EX: u32 = WS_EX_WINDOWEDGE
        | WS_EX_CLIENTEDGE
        | WS_EX_DLGMODALFRAME
        | WS_EX_STATICEDGE
        | WS_EX_APPWINDOW;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    const HWND_TOPMOST: isize = -1;
    const HWND_NOTOPMOST: isize = -2;
    const SW_HIDE: i32 = 0;
    const SW_SHOWNOACTIVATE: i32 = 4;

    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_DONOTROUND: u32 = 1;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_COLOR_NONE: u32 = 0xFFFFFFFE;

    pub fn apply(window: &Window) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        unsafe {
            let mut style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            style &= !FORBIDDEN_STYLE;
            style |= WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
            SetWindowLongPtrW(hwnd, GWL_STYLE, style as usize as isize);

            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            ex_style &= !FORBIDDEN_EX;
            ex_style |= WS_EX_TOOLWINDOW | WS_EX_NOREDIRECTIONBITMAP;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style as usize as isize);

            SetWindowPos(
                hwnd,
                0,
                0,
                0,
                0,
                0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );

            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &DWMWCP_DONOTROUND as *const u32 as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &DWMWA_COLOR_NONE as *const u32 as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }

    pub fn ensure(window: &Window) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            if (style & FORBIDDEN_STYLE) != 0
                || (style & WS_POPUP) == 0
                || (ex_style & FORBIDDEN_EX) != 0
                || (ex_style & WS_EX_TOOLWINDOW) == 0
                || (ex_style & WS_EX_NOREDIRECTIONBITMAP) == 0
            {
                apply(window);
            }
        }
    }

    pub fn set_visible(window: &Window, visible: bool) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        unsafe {
            ShowWindow(hwnd, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE });
        }
    }

    pub fn set_topmost(window: &Window, topmost: bool) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        unsafe {
            SetWindowPos(
                hwnd,
                if topmost { HWND_TOPMOST } else { HWND_NOTOPMOST },
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    pub fn set_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        ensure(window);
        let scale = window.scale_factor();
        let px = (x * scale).round() as i32;
        let py = (y * scale).round() as i32;
        let pw = (w * scale).round().max(1.0) as i32;
        let ph = (h * scale).round().max(1.0) as i32;
        unsafe {
            SetWindowPos(
                hwnd,
                0,
                px,
                py,
                pw,
                ph,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    pub fn set_pos_fast(window: &Window, x: f64, y: f64) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return;
        }
        let scale = window.scale_factor();
        let px = (x * scale).round() as i32;
        let py = (y * scale).round() as i32;
        unsafe {
            SetWindowPos(
                hwnd,
                0,
                px,
                py,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    pub fn inspect(window: &Window) -> (u32, u32, i32, i32, i32, i32) {
        let hwnd = window.hwnd();
        if hwnd == 0 {
            return (0, 0, 0, 0, 0, 0);
        }
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as usize as u32;
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as usize as u32;
            let mut wr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            let mut cr = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(hwnd, &mut wr);
            GetClientRect(hwnd, &mut cr);
            (
                style,
                ex_style,
                wr.right - wr.left,
                wr.bottom - wr.top,
                cr.right - cr.left,
                cr.bottom - cr.top,
            )
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_chrome {
    use core::ffi::{c_char, c_void};
    use tao::platform::macos::WindowExtMacOS;
    use tao::window::Window;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct CGPoint {
        pub x: f64,
        pub y: f64,
    }

    #[link(name = "objc")]
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> CGPoint;
        fn CGEventSourceKeyState(state_id: i32, key: u16) -> bool;
        fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    // NSWindowCollectionBehavior:
    //   CanJoinAllSpaces (1<<0) | Stationary (1<<4) | IgnoresCycle (1<<6) | FullScreenAuxiliary (1<<8)
    const COLLECTION_BEHAVIOR_OVERLAY: usize = (1 << 0) | (1 << 4) | (1 << 6) | (1 << 8);
    // NSStatusWindowLevel = 25, NSNormalWindowLevel = 0
    const NS_STATUS_WINDOW_LEVEL: isize = 25;
    const NS_NORMAL_WINDOW_LEVEL: isize = 0;

    pub fn apply(window: &Window) {
        let ns_window = window.ns_window();
        if ns_window.is_null() {
            return;
        }
        unsafe {
            let set_bool: extern "C" fn(*mut c_void, *const c_void, i8) =
                std::mem::transmute(objc_msgSend as *const ());
            let set_usize: extern "C" fn(*mut c_void, *const c_void, usize) =
                std::mem::transmute(objc_msgSend as *const ());

            let sel_opaque = sel_registerName(b"setOpaque:\0".as_ptr() as *const c_char);
            set_bool(ns_window, sel_opaque, 0);

            let sel_shadow = sel_registerName(b"setHasShadow:\0".as_ptr() as *const c_char);
            set_bool(ns_window, sel_shadow, 0);

            let sel_behavior =
                sel_registerName(b"setCollectionBehavior:\0".as_ptr() as *const c_char);
            set_usize(ns_window, sel_behavior, COLLECTION_BEHAVIOR_OVERLAY);
        }
    }

    pub fn set_visible(window: &Window, visible: bool) {
        let ns_window = window.ns_window();
        if ns_window.is_null() {
            window.set_visible(visible);
            return;
        }
        unsafe {
            if visible {
                // orderFrontRegardless：仅前置显示，不抢占当前 IDE 焦点（对齐 Windows SW_SHOWNOACTIVATE）
                let sel = sel_registerName(b"orderFrontRegardless\0".as_ptr() as *const c_char);
                let send: extern "C" fn(*mut c_void, *const c_void) =
                    std::mem::transmute(objc_msgSend as *const ());
                send(ns_window, sel);
            } else {
                let sel = sel_registerName(b"orderOut:\0".as_ptr() as *const c_char);
                let send: extern "C" fn(*mut c_void, *const c_void, *mut c_void) =
                    std::mem::transmute(objc_msgSend as *const ());
                send(ns_window, sel, std::ptr::null_mut());
            }
        }
    }

    pub fn set_topmost(window: &Window, topmost: bool) {
        window.set_always_on_top(topmost);
        let ns_window = window.ns_window();
        if ns_window.is_null() {
            return;
        }
        unsafe {
            let sel = sel_registerName(b"setLevel:\0".as_ptr() as *const c_char);
            let send: extern "C" fn(*mut c_void, *const c_void, isize) =
                std::mem::transmute(objc_msgSend as *const ());
            send(
                ns_window,
                sel,
                if topmost {
                    NS_STATUS_WINDOW_LEVEL
                } else {
                    NS_NORMAL_WINDOW_LEVEL
                },
            );
        }
    }

    pub fn cursor_pos() -> Option<(i32, i32)> {
        unsafe {
            let ev = CGEventCreate(std::ptr::null());
            if ev.is_null() {
                return None;
            }
            let pt = CGEventGetLocation(ev);
            CFRelease(ev);
            Some((pt.x.round() as i32, pt.y.round() as i32))
        }
    }

    pub fn alt_shift_down() -> bool {
        unsafe {
            let opt = CGEventSourceKeyState(1, 58) || CGEventSourceKeyState(1, 61);
            let shift = CGEventSourceKeyState(1, 56) || CGEventSourceKeyState(1, 60);
            opt && shift
        }
    }

    pub fn left_mouse_down() -> Option<bool> {
        unsafe { Some(CGEventSourceButtonState(1, 0)) }
    }
}

#[cfg(target_os = "linux")]
pub mod linux_x11 {
    use core::ffi::{c_char, c_int, c_uint, c_ulong, c_void};
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};

    const RTLD_LAZY: c_int = 1;
    const BUTTON1_MASK: c_uint = 1 << 8;

    extern "C" {
        fn dlopen(filename: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    type XOpenDisplayFn = unsafe extern "C" fn(*const c_char) -> *mut c_void;
    type XDefaultRootWindowFn = unsafe extern "C" fn(*mut c_void) -> c_ulong;
    type XQueryPointerFn = unsafe extern "C" fn(
        *mut c_void,
        c_ulong,
        *mut c_ulong,
        *mut c_ulong,
        *mut c_int,
        *mut c_int,
        *mut c_int,
        *mut c_int,
        *mut c_uint,
    ) -> c_int;
    type XQueryKeymapFn = unsafe extern "C" fn(*mut c_void, *mut c_char) -> c_int;
    type XKeysymToKeycodeFn = unsafe extern "C" fn(*mut c_void, c_ulong) -> u8;

    struct X11Api {
        display: *mut c_void,
        root: c_ulong,
        x_query_pointer: XQueryPointerFn,
        x_query_keymap: XQueryKeymapFn,
        x_keysym_to_keycode: XKeysymToKeycodeFn,
    }

    // X11 Display 指针始终经由 Mutex 串行化访问
    unsafe impl Send for X11Api {}

    static X11: OnceLock<Option<Mutex<X11Api>>> = OnceLock::new();
    static WORKAREA_CACHE: OnceLock<Mutex<(Instant, Option<(i32, i32, u32, u32)>)>> =
        OnceLock::new();

    fn get_api() -> Option<&'static Mutex<X11Api>> {
        X11.get_or_init(|| {
            if super::display_server() != super::DisplayServer::LinuxX11 {
                return None;
            }
            unsafe {
                let lib = dlopen(b"libX11.so.6\0".as_ptr() as *const c_char, RTLD_LAZY);
                if lib.is_null() {
                    return None;
                }
                let open_sym = dlsym(lib, b"XOpenDisplay\0".as_ptr() as *const c_char);
                let root_sym = dlsym(lib, b"XDefaultRootWindow\0".as_ptr() as *const c_char);
                let ptr_sym = dlsym(lib, b"XQueryPointer\0".as_ptr() as *const c_char);
                let map_sym = dlsym(lib, b"XQueryKeymap\0".as_ptr() as *const c_char);
                let kc_sym = dlsym(lib, b"XKeysymToKeycode\0".as_ptr() as *const c_char);
                if open_sym.is_null()
                    || root_sym.is_null()
                    || ptr_sym.is_null()
                    || map_sym.is_null()
                    || kc_sym.is_null()
                {
                    return None;
                }
                let x_open: XOpenDisplayFn = std::mem::transmute(open_sym);
                let x_root: XDefaultRootWindowFn = std::mem::transmute(root_sym);
                let display = x_open(std::ptr::null());
                if display.is_null() {
                    return None;
                }
                let root = x_root(display);
                Some(Mutex::new(X11Api {
                    display,
                    root,
                    x_query_pointer: std::mem::transmute(ptr_sym),
                    x_query_keymap: std::mem::transmute(map_sym),
                    x_keysym_to_keycode: std::mem::transmute(kc_sym),
                }))
            }
        })
        .as_ref()
    }

    pub fn is_available() -> bool {
        get_api().is_some()
    }

    pub fn query_pointer() -> Option<(i32, i32, u32)> {
        let api = get_api()?.lock().ok()?;
        let mut root_ret: c_ulong = 0;
        let mut child_ret: c_ulong = 0;
        let mut root_x: c_int = 0;
        let mut root_y: c_int = 0;
        let mut win_x: c_int = 0;
        let mut win_y: c_int = 0;
        let mut mask: c_uint = 0;
        let ok = unsafe {
            (api.x_query_pointer)(
                api.display,
                api.root,
                &mut root_ret,
                &mut child_ret,
                &mut root_x,
                &mut root_y,
                &mut win_x,
                &mut win_y,
                &mut mask,
            )
        };
        if ok != 0 {
            Some((root_x, root_y, mask))
        } else {
            None
        }
    }

    pub fn cursor_pos() -> Option<(i32, i32)> {
        query_pointer().map(|(x, y, _)| (x, y))
    }

    pub fn left_mouse_down() -> Option<bool> {
        query_pointer().map(|(_, _, mask)| (mask & BUTTON1_MASK) != 0)
    }

    pub fn is_any_keysym_down(keysyms: &[u64]) -> bool {
        if keysyms.is_empty() {
            return false;
        }
        let Some(lock) = get_api() else {
            return false;
        };
        let Ok(api) = lock.lock() else {
            return false;
        };
        let mut keys = [0 as c_char; 32];
        unsafe {
            (api.x_query_keymap)(api.display, keys.as_mut_ptr());
            for &sym in keysyms {
                let code = (api.x_keysym_to_keycode)(api.display, sym as c_ulong) as usize;
                if code > 0 && code < 256 {
                    let byte = keys[code / 8] as u8;
                    if (byte & (1u8 << (code % 8))) != 0 {
                        return true;
                    }
                }
            }
        }
        false
    }

    pub fn alt_shift_down() -> bool {
        // Alt_L=0xFFE9, Alt_R=0xFFEA; Shift_L=0xFFE1, Shift_R=0xFFE2
        is_any_keysym_down(&[0xFFE9, 0xFFEA]) && is_any_keysym_down(&[0xFFE1, 0xFFE2])
    }

    pub fn cached_net_workarea() -> Option<(i32, i32, u32, u32)> {
        if super::display_server() != super::DisplayServer::LinuxX11 {
            return None;
        }
        let cache = WORKAREA_CACHE.get_or_init(|| {
            Mutex::new((Instant::now() - Duration::from_secs(60), None))
        });
        if let Ok(mut guard) = cache.lock() {
            if guard.0.elapsed() < Duration::from_secs(5) {
                return guard.1;
            }
            let fetched = std::process::Command::new("xprop")
                .args(["-root", "_NET_WORKAREA"])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| super::parse_xprop_net_workarea(&s));
            *guard = (Instant::now(), fetched);
            return fetched;
        }
        None
    }
}

/// Windows 11 / macOS 透明浮窗装饰收敛：
///   - Windows：彻底剥离非客户区样式位并强制 WS_POPUP + DWM 去圆角/去边框；
///   - macOS：设置非不透明、无阴影与全空间辅助悬浮行为（CanJoinAllSpaces | FullScreenAuxiliary）。
#[cfg(windows)]
pub fn apply_transparent_chrome(window: &Window) {
    win_chrome::apply(window);
}

#[cfg(target_os = "macos")]
pub fn apply_transparent_chrome(window: &Window) {
    macos_chrome::apply(window);
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn apply_transparent_chrome(_window: &Window) {}

/// O(1) 检查并剥离被 tao 异步队列恢复的标题栏/边框样式位。
#[cfg(windows)]
pub fn ensure_frameless_popup(window: &Window) {
    win_chrome::ensure(window);
}

#[cfg(not(windows))]
pub fn ensure_frameless_popup(_window: &Window) {}

/// 同步切换窗口显隐（Windows 走 SW_SHOWNOACTIVATE，macOS 走 orderFrontRegardless，绝不抢占 IDE 焦点）。
#[cfg(windows)]
pub fn set_window_visible(window: &Window, visible: bool) {
    win_chrome::set_visible(window, visible);
}

#[cfg(target_os = "macos")]
pub fn set_window_visible(window: &Window, visible: bool) {
    macos_chrome::set_visible(window, visible);
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn set_window_visible(window: &Window, visible: bool) {
    window.set_visible(visible);
}

/// 同步切换置顶状态（Windows 走 SetWindowPos，macOS 同步设置 NSStatusWindowLevel）。
#[cfg(windows)]
pub fn set_window_topmost(window: &Window, topmost: bool) {
    win_chrome::set_topmost(window, topmost);
}

#[cfg(target_os = "macos")]
pub fn set_window_topmost(window: &Window, topmost: bool) {
    macos_chrome::set_topmost(window, topmost);
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn set_window_topmost(window: &Window, topmost: bool) {
    window.set_always_on_top(topmost);
}

/// 原子同步设置窗口位置与宽高（逻辑像素），避免拆成异步 position + size 时相互竞争或被约束截断。
#[cfg(windows)]
pub fn set_window_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
    win_chrome::set_bounds(window, x, y, w, h);
}

#[cfg(not(windows))]
pub fn set_window_bounds(window: &Window, x: f64, y: f64, w: f64, h: f64) {
    use tao::dpi::{LogicalPosition, LogicalSize};
    window.set_inner_size(LogicalSize::new(w, h));
    window.set_outer_position(LogicalPosition::new(x, y));
}

/// 60fps 平滑原子位移（不改尺寸、不抢焦点，供小鹊桌宠自由飞行使用）。
#[cfg(windows)]
pub fn set_window_pos_fast(window: &Window, x: f64, y: f64) {
    win_chrome::set_pos_fast(window, x, y);
}

#[cfg(not(windows))]
pub fn set_window_pos_fast(window: &Window, x: f64, y: f64) {
    use tao::dpi::LogicalPosition;
    window.set_outer_position(LogicalPosition::new(x, y));
}

/// 读取全局鼠标指针位置（物理/屏坐标），供小鹊「唤来光标旁」与眼动/跟随互动。
#[cfg(windows)]
pub fn cursor_pos() -> Option<(i32, i32)> {
    #[repr(C)]
    struct POINT {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(pt: *mut POINT) -> i32;
    }
    let mut pt = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut pt) } != 0 {
        Some((pt.x, pt.y))
    } else {
        None
    }
}

#[cfg(target_os = "macos")]
pub fn cursor_pos() -> Option<(i32, i32)> {
    macos_chrome::cursor_pos()
}

#[cfg(target_os = "linux")]
pub fn cursor_pos() -> Option<(i32, i32)> {
    linux_x11::cursor_pos()
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn cursor_pos() -> Option<(i32, i32)> {
    None
}

/// 检测是否同时按住 Alt+Shift（macOS 为 Option+Shift）：用于在鼠标穿透模式下临时暂停穿透。
#[cfg(windows)]
pub fn alt_shift_down() -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    const VK_SHIFT: i32 = 0x10;
    const VK_MENU: i32 = 0x12;
    unsafe {
        (((GetAsyncKeyState(VK_MENU) as u16) & 0x8000) != 0)
            && (((GetAsyncKeyState(VK_SHIFT) as u16) & 0x8000) != 0)
    }
}

#[cfg(target_os = "macos")]
pub fn alt_shift_down() -> bool {
    macos_chrome::alt_shift_down()
}

#[cfg(target_os = "linux")]
pub fn alt_shift_down() -> bool {
    linux_x11::alt_shift_down()
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn alt_shift_down() -> bool {
    false
}

/// 返回 (style, ex_style, win_w, win_h, client_w, client_h)，供 --selftest-chrome 验证无边框。
#[cfg(windows)]
pub fn inspect_chrome(window: &Window) -> (u32, u32, i32, i32, i32, i32) {
    win_chrome::inspect(window)
}

#[cfg(not(windows))]
pub fn inspect_chrome(_window: &Window) -> (u32, u32, i32, i32, i32, i32) {
    (0, 0, 0, 0, 0, 0)
}

/// on=true 表示开启穿透（HUD 不再接收鼠标）。返回是否设置成功。
#[cfg(windows)]
pub fn set_click_through(window: &Window, on: bool) -> bool {
    use tao::platform::windows::WindowExtWindows;

    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TRANSPARENT: isize = 0x0000_0020;
    const WS_EX_LAYERED: isize = 0x0008_0000;

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
    }

    let hwnd = window.hwnd();
    if hwnd == 0 {
        return false;
    }
    let mut style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
    if on {
        style |= WS_EX_TRANSPARENT | WS_EX_LAYERED;
    } else {
        style &= !WS_EX_TRANSPARENT;
    }
    unsafe { SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style) };
    let after = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
    ((after & WS_EX_TRANSPARENT) != 0) == on
}

#[cfg(target_os = "macos")]
pub fn set_click_through(window: &Window, on: bool) -> bool {
    use core::ffi::{c_char, c_void};
    use tao::platform::macos::WindowExtMacOS;

    #[link(name = "objc")]
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    let ns_window = window.ns_window();
    if ns_window.is_null() {
        return false;
    }
    unsafe {
        let sel = sel_registerName(b"setIgnoresMouseEvents:\0".as_ptr() as *const c_char);
        let send: extern "C" fn(*mut c_void, *const c_void, i8) =
            std::mem::transmute(objc_msgSend as *const ());
        send(ns_window, sel, if on { 1 } else { 0 });
    }
    true
}

#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn set_click_through(_window: &Window, _on: bool) -> bool {
    false // Linux X11/Wayland 缺少无外置依赖的统一整窗点击穿透开关
}

/// 系统当前是否处于「不该打扰」的状态（全屏 / 演示）。
#[cfg(windows)]
pub fn fullscreen_app_active() -> bool {
    let mut state: i32 = 0;
    let hr = unsafe { SHQueryUserNotificationState(&mut state) };
    hr == 0 && should_hide(state)
}

#[cfg(windows)]
#[link(name = "shell32")]
extern "system" {
    fn SHQueryUserNotificationState(state: *mut i32) -> i32;
}

#[cfg(not(windows))]
pub fn fullscreen_app_active() -> bool {
    false
}

/// 某块屏的工作区（扣掉任务栏 / macOS 菜单栏 / Linux _NET_WORKAREA），**物理像素**。
#[cfg(windows)]
pub fn work_area(monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    use tao::platform::windows::MonitorHandleExtWindows;

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    #[repr(C)]
    struct MONITORINFO {
        cb_size: u32,
        rc_monitor: RECT,
        rc_work: RECT,
        flags: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetMonitorInfoW(monitor: *mut core::ffi::c_void, info: *mut MONITORINFO) -> i32;
    }

    let mut info = MONITORINFO {
        cb_size: std::mem::size_of::<MONITORINFO>() as u32,
        rc_monitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
        rc_work: RECT { left: 0, top: 0, right: 0, bottom: 0 },
        flags: 0,
    };
    let ok = unsafe { GetMonitorInfoW(monitor.hmonitor() as *mut core::ffi::c_void, &mut info) };
    if ok == 0 {
        return None;
    }
    let w = info.rc_work.right - info.rc_work.left;
    let h = info.rc_work.bottom - info.rc_work.top;
    if w <= 0 || h <= 0 {
        return None;
    }
    Some((info.rc_work.left, info.rc_work.top, w as u32, h as u32))
}

#[cfg(target_os = "macos")]
pub fn work_area(monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    // macOS 主屏顶部菜单栏约占 25 逻辑像素；按 scale_factor 换算成物理像素扣除。
    let scale = monitor.scale_factor().max(1.0);
    let pos = monitor.position();
    let siz = monitor.size();
    let menubar_px = (25.0 * scale).round() as i32;
    if siz.height as i32 <= menubar_px {
        return None;
    }
    Some((pos.x, pos.y + menubar_px, siz.width, siz.height - menubar_px as u32))
}

#[cfg(target_os = "linux")]
pub fn work_area(monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    let raw = linux_x11::cached_net_workarea()?;
    let pos = monitor.position();
    let siz = monitor.size();
    intersect_workarea((pos.x, pos.y, siz.width, siz.height), raw)
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn work_area(_monitor: &tao::monitor::MonitorHandle) -> Option<(i32, i32, u32, u32)> {
    None
}

#[cfg(unix)]
fn read_lock_pid(port: u16) -> Option<u32> {
    let path = std::env::temp_dir().join(format!("magpie-hud-{port}.lock"));
    let text = std::fs::read_to_string(path).ok()?;
    text.trim().parse::<u32>().ok().filter(|&pid| pid > 0)
}

/// 已经有 HUD 在跑时，把那个窗口提到前面——第二实例自己退出，用户看到的是同一个窗口。
#[cfg(windows)]
pub fn focus_existing_hud_for_port(_port: u16) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class: *const u16, title: *const u16) -> isize;
        fn ShowWindow(hwnd: isize, cmd: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
    }
    let title: Vec<u16> = "鹊楼\0".encode_utf16().collect();
    let hwnd = unsafe { FindWindowW(std::ptr::null(), title.as_ptr()) };
    if hwnd == 0 {
        return false;
    }
    unsafe {
        ShowWindow(hwnd, 5); // SW_SHOW：托盘里藏起来过也能叫回来
        SetForegroundWindow(hwnd);
    }
    true
}

#[cfg(target_os = "macos")]
pub fn focus_existing_hud_for_port(port: u16) -> bool {
    let Some(pid) = read_lock_pid(port) else {
        return false;
    };
    let script = format!(
        "tell application \"System Events\" to set frontmost of first process whose unix id is {pid} to true"
    );
    std::process::Command::new("osascript")
        .args(["-e", &script])
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(target_os = "linux")]
pub fn focus_existing_hud_for_port(_port: u16) -> bool {
    if display_server() != DisplayServer::LinuxX11 {
        return false;
    }
    if std::process::Command::new("wmctrl")
        .args(["-a", "鹊楼"])
        .status()
        .is_ok_and(|s| s.success())
    {
        return true;
    }
    std::process::Command::new("xdotool")
        .args(["search", "--name", "鹊楼", "windowactivate"])
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn focus_existing_hud_for_port(_port: u16) -> bool {
    false
}

#[allow(dead_code)]
pub fn focus_existing_hud() -> bool {
    focus_existing_hud_for_port(3477)
}

/// 实时检测鼠标左键是否处于按下状态，用于在松手瞬间立刻结算四边磁吸。
#[cfg(windows)]
pub fn left_mouse_down() -> Option<bool> {
    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    const VK_LBUTTON: i32 = 0x01;
    let state = unsafe { GetAsyncKeyState(VK_LBUTTON) };
    Some(((state as u16) & 0x8000) != 0)
}

#[cfg(target_os = "macos")]
pub fn left_mouse_down() -> Option<bool> {
    macos_chrome::left_mouse_down()
}

#[cfg(target_os = "linux")]
pub fn left_mouse_down() -> Option<bool> {
    linux_x11::left_mouse_down()
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn left_mouse_down() -> Option<bool> {
    None
}

/// 单实例：同一个端口只允许一个 HUD 进程。
#[cfg(windows)]
pub fn claim_single_instance(port: u16) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: *mut core::ffi::c_void, owner: i32, name: *const u16) -> isize;
        fn GetLastError() -> u32;
    }
    const ERROR_ALREADY_EXISTS: u32 = 183;
    let name: Vec<u16> = format!("Local\\magpie-hud-{port}\0").encode_utf16().collect();
    let handle = unsafe { CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr()) };
    if handle == 0 {
        return true;
    }
    unsafe { GetLastError() != ERROR_ALREADY_EXISTS }
}

#[cfg(unix)]
pub fn claim_single_instance(port: u16) -> bool {
    use std::fs::OpenOptions;
    use std::io::{Seek, SeekFrom, Write};
    use std::os::unix::io::AsRawFd;

    const LOCK_EX: i32 = 2;
    const LOCK_NB: i32 = 4;
    extern "C" {
        fn flock(fd: i32, operation: i32) -> i32;
    }

    let path = std::env::temp_dir().join(format!("magpie-hud-{port}.lock"));
    let Ok(mut file) = OpenOptions::new().create(true).read(true).write(true).open(&path) else {
        return true;
    };
    let rc = unsafe { flock(file.as_raw_fd(), LOCK_EX | LOCK_NB) };
    if rc == 0 {
        // 写入当前 PID 供第二实例在 macOS/Linux 前置已有窗口；fd 保持到进程退出自动释放 flock
        let _ = file.set_len(0);
        let _ = file.seek(SeekFrom::Start(0));
        let _ = write!(file, "{}\n", std::process::id());
        let _ = file.flush();
        std::mem::forget(file);
        true
    } else {
        false
    }
}

#[cfg(all(not(windows), not(unix)))]
pub fn claim_single_instance(_port: u16) -> bool {
    true
}

/// 判定逻辑单独抽出来，方便单测（不依赖 Windows）
pub fn should_hide(notification_state: i32) -> bool {
    matches!(notification_state, 3 | 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_only_in_fullscreen_or_presentation() {
        assert!(!should_hide(1), "NOT_PRESENT");
        assert!(!should_hide(2), "BUSY 不该隐藏（用户可能只是忙）");
        assert!(should_hide(3), "D3D 全屏");
        assert!(should_hide(4), "演示模式");
        assert!(!should_hide(5), "ACCEPTS_NOTIFICATIONS");
        assert!(!should_hide(6), "QUIET_TIME");
        assert!(!should_hide(7), "APP");
    }

    #[test]
    fn detects_display_server_across_windows_macos_x11_and_wayland() {
        assert_eq!(
            detect_display_server_from_env("windows", None, None, None),
            DisplayServer::Win32
        );
        assert_eq!(
            detect_display_server_from_env("macos", None, None, None),
            DisplayServer::Cocoa
        );
        assert_eq!(
            detect_display_server_from_env("linux", Some("wayland"), Some("wayland-0"), Some(":0")),
            DisplayServer::LinuxWayland
        );
        assert_eq!(
            detect_display_server_from_env("linux", Some("x11"), None, Some(":0")),
            DisplayServer::LinuxX11
        );
        assert_eq!(
            detect_display_server_from_env("linux", None, None, Some(":1")),
            DisplayServer::LinuxX11
        );
        assert_eq!(
            detect_display_server_from_env("linux", None, Some("wayland-1"), Some(":0")),
            DisplayServer::LinuxWayland
        );
        assert_eq!(
            detect_display_server_from_env("linux", None, None, None),
            DisplayServer::Unknown
        );
    }

    #[test]
    fn parses_xprop_net_workarea_and_intersects_monitor_bounds() {
        let sample = "_NET_WORKAREA(CARDINAL) = 0, 27, 1920, 1053, 0, 27, 1920, 1053\n";
        let wa = parse_xprop_net_workarea(sample).expect("valid _NET_WORKAREA");
        assert_eq!(wa, (0, 27, 1920, 1053));

        assert_eq!(
            intersect_workarea((0, 0, 1920, 1080), wa),
            Some((0, 27, 1920, 1053))
        );
        // 副屏完全在 workarea 之外时返回 None（由调用方回退至该副屏整屏）
        assert_eq!(intersect_workarea((1920, 0, 2560, 1440), wa), None);
        assert!(parse_xprop_net_workarea("_NET_WORKAREA: not found.").is_none());
        assert!(parse_xprop_net_workarea("_NET_WORKAREA(CARDINAL) = 0, 0, 0, 100").is_none());
    }

    #[test]
    fn platform_capabilities_json_exposes_complete_matrix() {
        let cap = capabilities(true, true);
        let j = cap.to_json();
        assert_eq!(j["tray"].as_bool(), Some(true));
        assert_eq!(j["globalHotkeys"].as_bool(), Some(true));
        assert_eq!(j["hideDegradesToExit"].as_bool(), Some(false));
        assert!(!j["displayServer"].as_str().unwrap_or("").is_empty());

        let no_escape = capabilities(false, false);
        assert!(no_escape.hide_degrades_to_exit);
    }
}
