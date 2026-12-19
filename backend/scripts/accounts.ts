import password from '@inquirer/password'
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
  AdminGetUserCommand,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider'

const UserPoolId = process.env.POOL_ID
if (!UserPoolId) throw Error('Provide the stack PoolId in POOL_ID.')
const client = new CognitoIdentityProviderClient({})
for (const Username of ['coordinator', 'maya', 'arjun']) {
  const user = { UserPoolId, Username }
  try {
    await client.send(new AdminCreateUserCommand({ ...user, MessageAction: 'SUPPRESS' }))
  } catch (e) {
    if (!(e instanceof UsernameExistsException)) throw e
  }
  const info = await client.send(new AdminGetUserCommand(user))
  if (info.UserStatus !== 'CONFIRMED') {
    const Password = await password({ message: 'Set password for ' + Username, mask: false })
    await client.send(new AdminSetUserPasswordCommand({ ...user, Password, Permanent: true }))
  }
  const GroupName = Username === 'coordinator' ? 'coordinator' : 'volunteer'
  await client.send(new AdminAddUserToGroupCommand({ ...user, GroupName }))
  console.log(Username + ' ready in ' + GroupName)
}
