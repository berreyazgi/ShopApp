using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Identity;
using ShopApp.Application.Common.Interfaces;
using ShopApp.Application.Features.Authentication.DTOs;
using ShopApp.Infrastructure.Identity.Models;

namespace ShopApp.Infrastructure.Identity.Seed;

public static class IdentityRoleSeeder
{
    private static readonly string[] RequiredRoles = ["User", "Admin"];

    public static async Task SeedAsync(IServiceProvider services)
    {
        var roleManager = services.GetRequiredService<RoleManager<IdentityRole<Guid>>>();

        foreach (var role in RequiredRoles)
        {
            if (await roleManager.RoleExistsAsync(role))
                continue;

            var result = await roleManager.CreateAsync(new IdentityRole<Guid>(role));
            if (!result.Succeeded)
                throw new InvalidOperationException($"'{role}' rolü oluşturulamadı.");
        }
    }

    /// <summary>
    /// Bootstraps the first administrator from AdminSeed:Email / AdminSeed:Password.
    /// Returns false (does nothing) when either value is missing, an Admin already exists,
    /// or the e-mail is already registered — it never promotes or modifies an existing account.
    /// </summary>
    public static async Task<bool> SeedAdminAsync(IServiceProvider services)
    {
        var configuration = services.GetRequiredService<IConfiguration>();
        var email = configuration["AdminSeed:Email"];
        var password = configuration["AdminSeed:Password"];
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
            return false;

        var userManager = services.GetRequiredService<UserManager<KayitliKullanici>>();
        if ((await userManager.GetUsersInRoleAsync("Admin")).Count > 0 || await userManager.FindByEmailAsync(email) is not null)
            return false;

        await services.GetRequiredService<IIdentityService>().CreateWithRoleAsync(new RegisterRequest
        {
            Ad = configuration["AdminSeed:Ad"] ?? "Demo",
            Soyad = configuration["AdminSeed:Soyad"] ?? "Yönetici",
            Email = email,
            Sifre = password
        }, "Admin");
        return true;
    }
}
