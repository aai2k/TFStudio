use super::random_hex;
use std::{
    ffi::c_void,
    fs, io,
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle},
    },
    path::Path,
};
use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use windows::{
    Win32::{
        Foundation::{GENERIC_WRITE, HANDLE, HLOCAL, LocalFree},
        Security::{
            Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW,
            PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES,
        },
        Storage::FileSystem::{CREATE_NEW, CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_MODE},
        System::Pipes::PeekNamedPipe,
    },
    core::{PCWSTR, w},
};

const PREFIX: &str = r"\\.\pipe\tfstudio-live-";
pub(in super::super) type Stream = NamedPipeClient;

pub(in super::super) struct Listener {
    next: NamedPipeServer,
    address: String,
    security: Security,
}

impl Listener {
    pub(in super::super) fn bind() -> io::Result<(Self, String)> {
        let address = format!("{PREFIX}{}", random_hex::<16>()?);
        let security = Security::new()?;
        let next = make_pipe(&address, &security, true)?;
        Ok((
            Self {
                next,
                address: address.clone(),
                security,
            },
            address,
        ))
    }

    pub(in super::super) async fn accept(&mut self) -> io::Result<NamedPipeServer> {
        self.next.connect().await?;
        let next = make_pipe(&self.address, &self.security, false)?;
        Ok(std::mem::replace(&mut self.next, next))
    }
}

fn make_pipe(address: &str, security: &Security, first: bool) -> io::Result<NamedPipeServer> {
    let mut attributes = security.attributes();
    // SAFETY: attributes and its descriptor remain valid until CreateNamedPipeW returns.
    unsafe {
        ServerOptions::new()
            .first_pipe_instance(first)
            .reject_remote_clients(true)
            .create_with_security_attributes_raw(address, (&raw mut attributes).cast::<c_void>())
    }
}

pub(in super::super) async fn connect(address: &str) -> io::Result<Stream> {
    let valid = address
        .strip_prefix(PREFIX)
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit()));
    if !valid {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid live pipe address",
        ));
    }
    ClientOptions::new().open(address)
}

pub(in super::super) fn preflight(stream: &Stream) -> io::Result<()> {
    // SAFETY: the stream owns this overlapped pipe handle for the call. No buffers are passed.
    unsafe { PeekNamedPipe(HANDLE(stream.as_raw_handle()), None, 0, None, None, None)? };
    Ok(())
}

pub(super) fn private_file(path: &Path) -> io::Result<fs::File> {
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let descriptor = Security::new()?;
    // SAFETY: the path is NUL terminated, the security descriptor is valid for the call,
    // and the resulting handle is newly owned by this File.
    unsafe {
        let handle = CreateFileW(
            PCWSTR(path.as_ptr()),
            GENERIC_WRITE.0,
            FILE_SHARE_MODE(0),
            Some(&descriptor.attributes()),
            CREATE_NEW,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )?;
        Ok(fs::File::from_raw_handle(handle.0))
    }
}

struct Security(PSECURITY_DESCRIPTOR);

// SAFETY: this owns its non-moving, read-only LocalAlloc buffer. The owner frees it on drop.
unsafe impl Send for Security {}

impl Security {
    fn new() -> io::Result<Self> {
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        // SYSTEM and the object owner may access it. A protected DACL prevents inherited access.
        // SAFETY: the SDDL is NUL terminated and the API initializes the output pointer on success.
        unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                w!("D:P(A;;GA;;;SY)(A;;GA;;;OW)"),
                1,
                &mut descriptor,
                None,
            )?;
        }
        Ok(Self(descriptor))
    }

    fn attributes(&self) -> SECURITY_ATTRIBUTES {
        SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: self.0.0,
            bInheritHandle: false.into(),
        }
    }
}

impl Drop for Security {
    fn drop(&mut self) {
        // SAFETY: this pointer came from ConvertStringSecurityDescriptorToSecurityDescriptorW.
        unsafe { LocalFree(Some(HLOCAL(self.0.0))) };
    }
}
