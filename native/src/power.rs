#[cfg(windows)]
mod windows {
    #[repr(C)]
    #[derive(Default)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetSystemPowerStatus(status: *mut SystemPowerStatus) -> i32;
    }

    pub fn battery_status() -> Option<String> {
        let mut status = SystemPowerStatus::default();
        // 운영체제에 Windows SDK와 같은 배치의 초기화된 구조체를 넘긴다.
        let success = unsafe { GetSystemPowerStatus(&mut status) };
        if success == 0
            || (status.battery_flag != 255 && status.battery_flag & 128 != 0)
            || status.battery_life_percent > 100
        {
            return None;
        }
        let minutes =
            (status.battery_life_time != u32::MAX).then(|| status.battery_life_time.div_ceil(60));
        Some(
            serde_json::json!({
                "percent": status.battery_life_percent,
                "minutes": minutes,
                "charging": status.battery_flag != 255 && status.battery_flag & 8 != 0,
                "normal": null,
                "cycles": null
            })
            .to_string(),
        )
    }
}

pub fn battery_status() -> Option<String> {
    #[cfg(windows)]
    {
        windows::battery_status()
    }
    #[cfg(not(windows))]
    {
        None
    }
}
