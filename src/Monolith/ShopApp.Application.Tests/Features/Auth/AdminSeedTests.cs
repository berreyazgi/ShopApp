using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ShopApp.Application.Common.Interfaces;
using ShopApp.Infrastructure.Identity.Models;
using ShopApp.Infrastructure.Identity.Seed;
using ShopApp.Infrastructure.Identity.Services;
using ShopApp.Infrastructure.Persistence.Context;

namespace ShopApp.Application.Tests.Features.Auth;

public class AdminSeedTests
{
    private static ServiceProvider BuildServices(Dictionary<string, string?> settings)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton<IConfiguration>(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
        var dbName = Guid.NewGuid().ToString();
        services.AddDbContext<ShopAppDbContext>(o => o
            .UseInMemoryDatabase(dbName)
            .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning)));
        services.AddIdentity<KayitliKullanici, IdentityRole<Guid>>().AddEntityFrameworkStores<ShopAppDbContext>();
        services.AddHttpContextAccessor();
        services.AddScoped<IIdentityService, IdentityService>();
        return services.BuildServiceProvider();
    }

    private static async Task<bool> Seed(ServiceProvider sp)
    {
        using var scope = sp.CreateScope();
        await IdentityRoleSeeder.SeedAsync(scope.ServiceProvider);
        return await IdentityRoleSeeder.SeedAdminAsync(scope.ServiceProvider);
    }

    private static async Task<int> AdminCount(ServiceProvider sp)
    {
        using var scope = sp.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<KayitliKullanici>>();
        return (await users.GetUsersInRoleAsync("Admin")).Count;
    }

    private static readonly Dictionary<string, string?> ValidSettings = new()
    {
        ["AdminSeed:Email"] = "admin@demo.local",
        ["AdminSeed:Password"] = "DemoPassw0rd!"
    };

    [Fact]
    public async Task SeedAdmin_WithoutConfiguration_DoesNothing()
    {
        using var sp = BuildServices([]);
        Assert.False(await Seed(sp));
        Assert.Equal(0, await AdminCount(sp));
    }

    [Fact]
    public async Task SeedAdmin_CreatesAdminOnce_AndIsIdempotent()
    {
        using var sp = BuildServices(ValidSettings);
        Assert.True(await Seed(sp));
        Assert.False(await Seed(sp));
        Assert.Equal(1, await AdminCount(sp));
    }

    [Fact]
    public async Task SeedAdmin_NeverPromotesExistingAccount()
    {
        using var sp = BuildServices(ValidSettings);
        using (var scope = sp.CreateScope())
        {
            await IdentityRoleSeeder.SeedAsync(scope.ServiceProvider);
            var users = scope.ServiceProvider.GetRequiredService<UserManager<KayitliKullanici>>();
            await users.CreateAsync(new KayitliKullanici { UserName = "admin@demo.local", Email = "admin@demo.local", Ad = "A", Soyad = "B", Durum = "Aktif" }, "DemoPassw0rd!");
        }

        Assert.False(await Seed(sp));
        Assert.Equal(0, await AdminCount(sp));
    }
}
