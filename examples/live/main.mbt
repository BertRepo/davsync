///|
async fn main {
  guard @env.get_env_var("DAVSYNC_COLLECTION") is Some(collection) else {
    println("Set DAVSYNC_COLLECTION to a calendar URL ending in /")
    @env.exit(2)
  }
  let authorization = match @env.get_env_var("DAVSYNC_USER") {
    Some(user) =>
      @client.basic_auth(
        user,
        @env.get_env_var("DAVSYNC_PASSWORD").unwrap_or(""),
      )
    None => ""
  }
  let client = @client.Client::new(
    collection,
    transport=@client.fetch_transport(authorization~),
  )
  for round in 1..<3 {
    let result = client.sync()
    println(
      "round=\{round} full=\{result.full} resources=\{result.snapshot.resources.length()} requests=\{result.requests} downloaded=\{result.downloaded} reused=\{result.reused} removed=\{result.removed} bytes=\{result.downloaded_bytes}",
    )
  }
}
